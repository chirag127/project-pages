import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { aside, escapeMd, mdLink } from '../../build/markdown.ts';
import type { ProjectConfig } from '../../config/types.ts';
import {
  assetUrl,
  changelogPage,
  docsPages,
  pageUrl,
  privacyPage,
  readRepoFile,
  resolveInRepo,
  supportPage,
  supportUrl,
  termsPage,
} from '../shared.ts';
import type { PageAsset, PageSpec, TemplateContext } from '../types.ts';

/**
 * Page set for web apps and websites (type 'webapp').
 *
 * Required pages (contract 2026-12-09): home, launch link, features, privacy, terms.
 * This template also adds screenshots, docs and changelog pages when the
 * project has that data, and a support page.
 *
 * Pages, in sidebar order:
 * - "" (home): Starlight hero with a launch button, feature cards and link cards.
 * - "launch": launch button, start steps, requirements, and install tabs when
 *   the app can be installed as a progressive web app.
 * - "features": one card per feature.
 * - "screenshots": a gallery with alt text, when project.screenshots is set.
 * - "docs/...": from project.docsDir.
 * - "changelog": rendered from project.changelogFile.
 * - "privacy" and "terms": from project.legal. Without legal data, both pages
 *   say they need review instead of guessing.
 * - "support": where to ask for help.
 *
 * project.details shape (all fields optional):
 * {
 *   "launchUrl": "https://...",        // defaults to project.homepage
 *   "launchLabel": "Open Unit Calc",   // button text, defaults to "Open <name>"
 *   "features": [                       // strings or objects
 *     "Short feature",
 *     { "title": "Offline", "description": "Works with no network.", "icon": "approve-check" }
 *   ],
 *   "requirements": ["A current web browser"],
 *   "installable": true                 // defaults to what the web manifest says
 * }
 *
 * When "installable" is not set, the template reads a web app manifest from
 * ctx.projectRoot (manifest.webmanifest, site.webmanifest, or the same names
 * and manifest.json under public/ or static/). The app counts as installable
 * when the manifest's display mode is standalone, fullscreen, minimal-ui or
 * window-controls-overlay.
 */

/** Starlight icon names a feature card may use. Others fail the build, so they are refused here. */
export const FEATURE_ICONS = [
  'add-document',
  'analytics',
  'approve-check',
  'approve-check-circle',
  'clock',
  'cloud-download',
  'code-branch',
  'comment',
  'database',
  'desktop',
  'document',
  'download',
  'email',
  'external',
  'heart',
  'information',
  'laptop',
  'link',
  'list-format',
  'magnifier',
  'mobile-android',
  'notes',
  'open-book',
  'padlock',
  'pencil',
  'puzzle',
  'random',
  'rocket',
  'server',
  'setting',
  'star',
  'translate',
  'warning',
] as const;

export type FeatureIcon = (typeof FEATURE_ICONS)[number];

export interface WebappFeature {
  title: string;
  description?: string;
  icon?: FeatureIcon;
}

export interface WebappDetails {
  launchUrl?: string;
  launchLabel?: string;
  features: WebappFeature[];
  requirements: string[];
  installable?: boolean;
}

const MANIFEST_FILES = [
  'manifest.webmanifest',
  'site.webmanifest',
  'public/manifest.webmanifest',
  'public/site.webmanifest',
  'public/manifest.json',
  'static/manifest.webmanifest',
  'static/manifest.json',
];

const INSTALLABLE_DISPLAY = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];

const HOME_FEATURE_LIMIT = 4;

const ORDER = {
  launch: 10,
  features: 20,
  screenshots: 30,
  docs: 50,
  changelog: 80,
  privacy: 90,
  terms: 91,
  support: 95,
} as const;

const COMPONENTS =
  "import { Aside, Card, CardGrid, LinkButton, LinkCard, Steps, TabItem, Tabs } from '@astrojs/starlight/components';";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isWebUrl(value: string): boolean {
  return /^https?:\/\/\S+$/.test(value);
}

/** Read and check project.details. Throws with the field path on a wrong shape. */
export function parseDetails(project: ProjectConfig): WebappDetails {
  const where = `${project.slug}: details`;
  const raw: Record<string, unknown> = project.details ?? {};
  const details: WebappDetails = { features: [], requirements: [] };

  if (raw.launchUrl !== undefined) {
    if (!isText(raw.launchUrl) || !isWebUrl(raw.launchUrl)) {
      throw new Error(`${where}.launchUrl must be an http or https URL`);
    }
    details.launchUrl = raw.launchUrl;
  }
  if (raw.launchLabel !== undefined) {
    if (!isText(raw.launchLabel)) throw new Error(`${where}.launchLabel must be a non-empty string`);
    details.launchLabel = raw.launchLabel;
  }
  if (raw.installable !== undefined) {
    if (typeof raw.installable !== 'boolean') throw new Error(`${where}.installable must be true or false`);
    details.installable = raw.installable;
  }
  if (raw.requirements !== undefined) {
    if (!Array.isArray(raw.requirements) || !raw.requirements.every(isText)) {
      throw new Error(`${where}.requirements must be a list of non-empty strings`);
    }
    details.requirements = raw.requirements;
  }
  if (raw.features !== undefined) {
    if (!Array.isArray(raw.features)) throw new Error(`${where}.features must be a list`);
    details.features = raw.features.map((item: unknown, index): WebappFeature => {
      const at = `${where}.features[${index}]`;
      if (isText(item)) return { title: item };
      if (!isRecord(item) || !isText(item.title)) {
        throw new Error(`${at} must be a string or an object with a "title"`);
      }
      const feature: WebappFeature = { title: item.title };
      if (item.description !== undefined) {
        if (!isText(item.description)) throw new Error(`${at}.description must be a non-empty string`);
        feature.description = item.description;
      }
      if (item.icon !== undefined) {
        if (typeof item.icon !== 'string' || !(FEATURE_ICONS as readonly string[]).includes(item.icon)) {
          throw new Error(`${at}.icon must be one of: ${FEATURE_ICONS.join(', ')}`);
        }
        feature.icon = item.icon as FeatureIcon;
      }
      return feature;
    });
  }
  return details;
}

/**
 * Whether the web manifest in the project folder makes the app installable.
 * Undefined when there is no web manifest. Browser extension manifests are skipped.
 */
export function manifestInstallable(projectRoot: string): boolean | undefined {
  for (const rel of MANIFEST_FILES) {
    const file = join(projectRoot, rel);
    if (!existsSync(file)) continue;
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`Invalid JSON in web manifest ${rel}: ${(error as Error).message}`);
    }
    if (!isRecord(data) || 'manifest_version' in data) continue;
    return typeof data.display === 'string' && INSTALLABLE_DISPLAY.includes(data.display);
  }
  return undefined;
}

/** Text for an HTML attribute that Starlight renders with set:html. */
function htmlText(text: string): string {
  return text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

/** A JSX attribute whose value is a safe string expression. */
function attr(name: string, value: string): string {
  return `${name}={${JSON.stringify(value)}}`;
}

/** A JSX attribute for props that Starlight renders as HTML (Card and LinkCard titles). */
function htmlAttr(name: string, value: string): string {
  return attr(name, htmlText(value));
}

/** Plain text as a JSX child. Astro escapes string expressions. */
function jsxText(text: string): string {
  return `{${JSON.stringify(text)}}`;
}

function featureCard(feature: WebappFeature): string {
  const props = [htmlAttr('title', feature.title)];
  if (feature.icon) props.push(attr('icon', feature.icon));
  const body = feature.description ? escapeMd(feature.description) : '';
  return `<Card ${props.join(' ')}>\n\n${body}\n\n</Card>`;
}

function featureGrid(features: WebappFeature[]): string {
  return `<CardGrid>\n\n${features.map(featureCard).join('\n\n')}\n\n</CardGrid>`;
}

function linkCard(title: string, href: string, description?: string): string {
  const props = [htmlAttr('title', title), attr('href', href)];
  if (description) props.push(htmlAttr('description', description));
  return `<LinkCard ${props.join(' ')} />`;
}

function launchButton(url: string, label: string): string {
  return `<LinkButton ${attr('href', url)} icon="external">${jsxText(label)}</LinkButton>`;
}

function missingLaunchAside(name: string): string {
  return [
    '<Aside type="caution" title="Needs review">',
    '',
    `The launch link for ${escapeMd(name)} is not set yet. Until it is, ask for it on the issue tracker.`,
    '',
    '</Aside>',
  ].join('\n');
}

/** Heading text of the newest release: the first "## " line of the changelog. */
export function latestRelease(ctx: TemplateContext): string | undefined {
  const file = ctx.project.changelogFile;
  if (!file) return undefined;
  const text = readRepoFile(ctx, file);
  if (text === undefined) return undefined;
  const match = /^##\s+(.+?)\s*#*\s*$/m.exec(text);
  return match?.[1];
}

function mdx(parts: string[]): string {
  return `${[COMPONENTS, ...parts.filter(part => part !== '')].join('\n\n')}\n`;
}

interface Built {
  details: WebappDetails;
  launchUrl: string | undefined;
  launchLabel: string;
  installable: boolean;
}

function homePage(ctx: TemplateContext, built: Built, related: PageSpec[]): PageSpec {
  const { project } = ctx;
  const actions: Record<string, unknown>[] = [];
  if (built.launchUrl) {
    actions.push({ text: built.launchLabel, link: built.launchUrl, icon: 'external', variant: 'primary' });
  }
  actions.push({ text: 'Features', link: pageUrl(ctx, 'features'), icon: 'right-arrow', variant: 'secondary' });
  actions.push({ text: 'Source code', link: project.repoUrl, icon: 'github', variant: 'minimal' });

  const parts: string[] = [];
  if (!built.launchUrl) parts.push(missingLaunchAside(project.name));

  const features = built.details.features;
  if (features.length > 0) {
    parts.push('## What it does', featureGrid(features.slice(0, HOME_FEATURE_LIMIT)));
    if (features.length > HOME_FEATURE_LIMIT) {
      parts.push(mdLink(`See all ${features.length} features`, pageUrl(ctx, 'features')));
    }
  }

  const latest = latestRelease(ctx);
  const cards = related.map(page => {
    const description = page.slug === 'changelog' && latest ? `Latest release: ${latest}` : page.description;
    return linkCard(page.label ?? page.title, pageUrl(ctx, page.slug), description);
  });
  cards.push(linkCard('Source code', project.repoUrl, 'Read the code and every change on GitHub.'));
  parts.push(`## More about ${escapeMd(project.name)}`, `<CardGrid>\n\n${cards.join('\n\n')}\n\n</CardGrid>`);

  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    order: 0,
    format: 'mdx',
    frontmatter: {
      hero: {
        title: htmlText(project.name),
        tagline: htmlText(project.summary),
        actions,
      },
    },
    body: mdx(parts),
  };
}

function installTabs(name: string): string {
  const safe = escapeMd(name);
  const tab = (label: string, icon: string, steps: string[]) =>
    [
      `<TabItem ${attr('label', label)} ${attr('icon', icon)}>`,
      '',
      '<Steps>',
      '',
      steps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
      '',
      '</Steps>',
      '',
      '</TabItem>',
    ].join('\n');
  return [
    '<Tabs syncKey="webapp-install">',
    '',
    tab('Computer', 'laptop', [
      `Open ${safe} in Chrome or Edge.`,
      'Select the install icon at the right end of the address bar.',
      'Select **Install**.',
    ]),
    '',
    tab('Android', 'mobile-android', [
      `Open ${safe} in Chrome.`,
      'Open the browser menu.',
      'Select **Add to Home screen** or **Install app**.',
    ]),
    '',
    tab('iPhone or iPad', 'apple', [`Open ${safe} in Safari.`, 'Select **Share**.', 'Select **Add to Home Screen**.']),
    '',
    '</Tabs>',
  ].join('\n');
}

function launchPage(ctx: TemplateContext, built: Built): PageSpec {
  const { project } = ctx;
  const name = escapeMd(project.name);
  const parts: string[] = [];

  if (built.launchUrl) {
    parts.push(
      `${name} runs in your web browser. There is nothing to download.`,
      launchButton(built.launchUrl, built.launchLabel),
      `The address is ${mdLink(built.launchUrl, built.launchUrl)}.`,
      '## How to start',
      [
        '<Steps>',
        '',
        `1. Select **${escapeMd(built.launchLabel)}** above. ${name} opens in your browser.`,
        '2. Bookmark the page so you can come back to it.',
        `3. If something does not work, ${mdLink('open an issue', supportUrl(ctx))}.`,
        '',
        '</Steps>',
      ].join('\n'),
    );
  } else {
    parts.push(missingLaunchAside(project.name));
  }

  parts.push('## What you need');
  const requirements = built.details.requirements;
  parts.push(
    requirements.length > 0
      ? requirements.map(item => `- ${escapeMd(item)}`).join('\n')
      : '- A current web browser, such as Chrome, Edge, Firefox or Safari.',
  );

  if (built.installable) {
    parts.push(
      '## Install it as an app',
      `You can add ${name} to your computer or phone. It then opens in its own window, like other apps.`,
      installTabs(project.name),
    );
  }

  return {
    slug: 'launch',
    title: `Open ${project.name}`,
    label: 'Launch',
    description: `How to open ${project.name} in your browser.`,
    order: ORDER.launch,
    format: 'mdx',
    body: mdx(parts),
  };
}

function featuresPage(ctx: TemplateContext, built: Built): PageSpec {
  const { project } = ctx;
  const parts: string[] = [escapeMd(project.summary)];
  const features = built.details.features;
  if (features.length > 0) {
    parts.push(featureGrid(features));
  } else {
    parts.push(
      [
        '<Aside type="note" title="Feature list not written yet">',
        '',
        `The feature list for ${escapeMd(project.name)} has not been written yet. The summary above describes what it does.`,
        '',
        '</Aside>',
      ].join('\n'),
    );
  }
  if (built.launchUrl) parts.push(launchButton(built.launchUrl, built.launchLabel));
  return {
    slug: 'features',
    title: 'Features',
    description: `What ${project.name} can do.`,
    order: ORDER.features,
    format: 'mdx',
    body: mdx(parts),
  };
}

/** Screenshot gallery. Repo-relative images are copied to public/<slug>/screenshots/. */
function screenshotsPage(ctx: TemplateContext): PageSpec | undefined {
  const shots = ctx.project.screenshots ?? [];
  if (shots.length === 0) return undefined;
  const assets: PageAsset[] = [];
  const figures = shots.map((shot, index) => {
    let src = shot.src;
    if (!/^https:\/\//.test(shot.src)) {
      const from = resolveInRepo(ctx.repoRoot, shot.src);
      const to = `${ctx.project.slug}/screenshots/${index + 1}-${basename(from)}`;
      assets.push({ from, to });
      src = encodeURI(assetUrl(ctx, to));
    }
    const caption = shot.caption ? `<figcaption>${jsxText(shot.caption)}</figcaption>` : '';
    return `<figure>\n<img ${attr('src', src)} ${attr('alt', shot.alt)} loading="lazy" decoding="async" />\n${caption}\n</figure>`;
  });
  return {
    slug: 'screenshots',
    title: 'Screenshots',
    description: `Screenshots of ${ctx.project.name}.`,
    order: ORDER.screenshots,
    format: 'mdx',
    body: mdx([`<CardGrid>\n\n${figures.join('\n\n')}\n\n</CardGrid>`]),
    assets,
  };
}

/** Privacy or terms page when project.legal is missing: say so, do not guess. */
function legalNeedsReviewPage(ctx: TemplateContext, slug: 'privacy' | 'terms'): PageSpec {
  const { project } = ctx;
  const title = slug === 'privacy' ? 'Privacy policy' : 'Terms of use';
  const what = slug === 'privacy' ? 'privacy policy' : 'terms of use';
  return {
    slug,
    title,
    description: `The ${what} for ${project.name}.`,
    order: slug === 'privacy' ? ORDER.privacy : ORDER.terms,
    body: [
      aside(
        'caution',
        'Needs review',
        `The ${what} for ${escapeMd(project.name)} has not been checked against the code yet. Do not rely on this page until it is reviewed.`,
      ),
      `Questions go to ${mdLink('the project issue tracker', supportUrl(ctx))}.`,
      '',
    ].join('\n\n'),
  };
}

export function pages(ctx: TemplateContext): PageSpec[] {
  const { project } = ctx;
  const details = parseDetails(project);
  const launchUrl = details.launchUrl ?? project.homepage;
  const built: Built = {
    details,
    launchUrl,
    launchLabel: details.launchLabel ?? `Open ${project.name}`,
    installable: details.installable ?? manifestInstallable(ctx.projectRoot) ?? false,
  };

  const changelog = changelogPage(ctx, ORDER.changelog);
  const rest = [
    launchPage(ctx, built),
    featuresPage(ctx, built),
    screenshotsPage(ctx),
    ...docsPages(ctx, ORDER.docs),
    changelog,
    privacyPage(ctx, ORDER.privacy) ?? legalNeedsReviewPage(ctx, 'privacy'),
    termsPage(ctx, ORDER.terms) ?? legalNeedsReviewPage(ctx, 'terms'),
    supportPage(ctx, ORDER.support),
  ].filter((page): page is PageSpec => page !== undefined);

  const related = rest.filter(page => !page.slug.startsWith('docs/') && page.slug !== 'launch');
  return [homePage(ctx, built, related), ...rest];
}
