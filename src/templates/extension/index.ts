/**
 * Page set for browser extensions (type 'extension').
 *
 * Required pages (contract 2026-12-09): home, features, install with store links,
 * screenshots, permissions explained, changelog, privacy policy, terms, support.
 *
 * Pages and slugs:
 *   ""             Home: summary, version badges, buttons, feature cards, store buttons,
 *                  first screenshot and cards for every other page (MDX).
 *   "features"     One card per feature from details.features (MDX).
 *   "install"      Store tabs with steps and buttons; "from source" tabs with steps for
 *                  Chrome, Edge and (when the manifest supports it) Firefox (MDX).
 *   "screenshots"  Gallery of figures with alt text and captions (MDX).
 *   "permissions"  Tables of API permissions, site access, optional permissions and
 *                  content script sites, read from manifest.json. Each row says what
 *                  the browser lets the permission do and why the project needs it
 *                  (from legal.permissions, then details.permissionReasons, else
 *                  "Needs review") (Markdown).
 *   "docs/..."     Pages from project.docsDir, when set.
 *   "changelog"    Rendered from project.changelogFile, else a link to GitHub Releases.
 *   "privacy", "terms"  From project.legal. Without legal data, a "needs review" page.
 *   "support"      Where and how to ask for help (MDX).
 *
 * project.details shape: see ./details.ts.
 * The manifest is read from ctx.projectRoot: see ./manifest.ts.
 */
import { basename } from 'node:path';
import { blobUrlFor } from '../../build/extra-pages.ts';
import { aside, escapeMd, mdLink } from '../../build/markdown.ts';
import { TYPE_LABELS } from '../../config/types.ts';
import {
  assetUrl,
  changelogPage,
  docsPages,
  pageUrl,
  privacyPage,
  resolveInRepo,
  supportUrl,
  termsPage,
} from '../shared.ts';
import type { PageAsset, PageSpec, TemplateContext } from '../types.ts';
import { type ExtensionDetails, readExtensionDetails } from './details.ts';
import { type ManifestInfo, readManifest } from './manifest.ts';
import {
  asideBlock,
  badge,
  card,
  codeBlock,
  type ExtensionIcon,
  importComponents,
  indent,
  jsxString,
  latestRelease,
  linkButton,
  linkCard,
} from './mdx.ts';
import { explainHost, explainMatch, explainPermission } from './permissions.ts';

const ORDER = {
  home: 0,
  features: 10,
  install: 20,
  screenshots: 30,
  permissions: 40,
  docs: 50,
  changelog: 80,
  privacy: 90,
  terms: 91,
  support: 95,
} as const;

const NEEDS_REVIEW_CELL = 'Needs review';
const FEATURE_ICONS: ExtensionIcon[] = ['star', 'rocket', 'puzzle', 'approve-check', 'setting', 'list-format'];

interface StoreInfo {
  icon: ExtensionIcon;
  action: string;
}

const STORES: Record<string, StoreInfo> = {
  chrome: { icon: 'chrome', action: 'Add to Chrome' },
  edge: { icon: 'edge', action: 'Get' },
  firefox: { icon: 'firefox', action: 'Add to Firefox' },
  safari: { icon: 'safari', action: 'Get' },
};

function storeInfo(store: string): StoreInfo {
  return STORES[store.toLowerCase()] ?? { icon: 'external', action: 'Install' };
}

function repoBase(ctx: TemplateContext): string {
  return ctx.project.repoUrl.replace(/\/+$/, '');
}

interface Shot {
  src: string;
  alt: string;
  caption?: string;
}

/** Screenshots with public URLs, plus the repo files to copy into public/<slug>/screenshots/. */
function screenshots(ctx: TemplateContext): { shots: Shot[]; assets: PageAsset[] } {
  const assets: PageAsset[] = [];
  const shots = (ctx.project.screenshots ?? []).map((shot, index) => {
    if (/^https:\/\//.test(shot.src)) return { src: shot.src, alt: shot.alt, caption: shot.caption };
    const from = resolveInRepo(ctx.repoRoot, shot.src);
    const to = `${ctx.project.slug}/screenshots/${index + 1}-${basename(from)}`;
    assets.push({ from, to });
    return { src: encodeURI(assetUrl(ctx, to)), alt: shot.alt, caption: shot.caption };
  });
  return { shots, assets };
}

/** One screenshot as a figure. Alt text and caption are JSX strings, never markup. */
function figure(shot: Shot): string {
  const lines = [
    '<figure>',
    `  <img src=${jsxString(shot.src)} alt=${jsxString(shot.alt)} loading="lazy" decoding="async" />`,
  ];
  if (shot.caption) lines.push(`  <figcaption>${jsxString(shot.caption)}</figcaption>`);
  lines.push('</figure>');
  return lines.join('\n');
}

function featureCards(details: ExtensionDetails): string {
  const cards = details.features.map((feature, index) =>
    card(feature.title, feature.description ? escapeMd(feature.description) : '', FEATURE_ICONS[index % 6] ?? 'star'),
  );
  return `<CardGrid>\n${cards.join('\n')}\n</CardGrid>`;
}

function storeButtons(ctx: TemplateContext): string {
  return (ctx.project.storeLinks ?? [])
    .map(link => linkButton(link.url, link.label, { icon: storeInfo(link.store).icon, iconPlacement: 'start' }))
    .join('\n');
}

interface Shared {
  details: ExtensionDetails;
  manifest: ManifestInfo | undefined;
  changelog: PageSpec | undefined;
  /** Slug of the first docs page, when project.docsDir has pages. */
  firstDocSlug: string | undefined;
}

/** The screenshot files are copied by the screenshots page; the home page reuses their URLs. */
function homePage(ctx: TemplateContext, shared: Shared, shots: Shot[]): PageSpec {
  const { project } = ctx;
  const { details, manifest, changelog } = shared;
  const components = new Set(['Badge', 'LinkButton', 'LinkCard']);

  const badges = [badge(TYPE_LABELS.extension, 'note')];
  if (manifest?.version) badges.push(badge(`Version ${manifest.version}`, 'success'));
  if (manifest?.manifestVersion) badges.push(badge(`Manifest V${manifest.manifestVersion}`));
  const release = changelog ? latestRelease(changelog.body) : undefined;
  if (release) badges.push(badge(`Latest release: ${release}`));

  const parts: string[] = [escapeMd(project.summary), badges.join('\n')];
  parts.push(
    [
      linkButton(pageUrl(ctx, 'install'), 'Install', { icon: 'download', iconPlacement: 'start' }),
      linkButton(pageUrl(ctx, 'features'), 'See the features', { variant: 'secondary', icon: 'right-arrow' }),
      linkButton(project.repoUrl, 'Source code', { variant: 'minimal', icon: 'github', iconPlacement: 'start' }),
    ].join('\n'),
  );

  if (details.features.length > 0) {
    components.add('Card').add('CardGrid');
    parts.push('## What it does', featureCards(details));
  }

  if ((project.storeLinks ?? []).length > 0) {
    parts.push('## Get it for your browser', storeButtons(ctx));
  }

  const first = shots[0];
  if (first) {
    parts.push('## See it', figure(first));
    if (shots.length > 1) parts.push(mdLink(`See all ${shots.length} screenshots`, pageUrl(ctx, 'screenshots')));
  }

  const cards = [
    linkCard('Features', pageUrl(ctx, 'features'), `What ${project.name} can do.`),
    linkCard('Install', pageUrl(ctx, 'install'), 'Get it from a store or load it from source.'),
    linkCard('Screenshots', pageUrl(ctx, 'screenshots'), 'Pictures of the extension in use.'),
    linkCard('Permissions explained', pageUrl(ctx, 'permissions'), 'What each permission allows, and why.'),
  ];
  if (shared.firstDocSlug) cards.push(linkCard('Docs', pageUrl(ctx, shared.firstDocSlug), 'Guides and how-tos.'));
  cards.push(
    linkCard('Changelog', pageUrl(ctx, 'changelog'), 'What changed in each release.'),
    linkCard('Privacy policy', pageUrl(ctx, 'privacy'), 'What data is collected, stored and sent.'),
    linkCard('Terms of use', pageUrl(ctx, 'terms'), 'The license and the rules for using it.'),
    linkCard('Support', pageUrl(ctx, 'support'), 'Ask a question or report a problem.'),
  );
  parts.push('## Learn more', cards.join('\n'));

  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    order: ORDER.home,
    format: 'mdx',
    body: `${importComponents(components)}\n\n${parts.join('\n\n')}\n`,
  };
}

function featuresPage(ctx: TemplateContext, details: ExtensionDetails): PageSpec {
  const { project } = ctx;
  const components = new Set(['LinkButton']);
  const parts: string[] = [];
  if (details.features.length > 0) {
    components.add('Card').add('CardGrid');
    parts.push(`${escapeMd(project.name)} can do these things:`, featureCards(details));
  } else {
    components.add('Aside');
    parts.push(
      escapeMd(project.summary),
      asideBlock(
        'caution',
        'Needs review',
        'The feature list has not been written yet. Add it as `details.features` in site.config.json.',
      ),
    );
  }
  parts.push(
    `To see what ${escapeMd(project.name)} may access to do this, read ${mdLink('the permissions page', pageUrl(ctx, 'permissions'))}.`,
    linkButton(pageUrl(ctx, 'install'), 'Install', { icon: 'download', iconPlacement: 'start' }),
  );
  return {
    slug: 'features',
    title: 'Features',
    description: `What ${project.name} can do.`,
    order: ORDER.features,
    format: 'mdx',
    body: `${importComponents(components)}\n\n${parts.join('\n\n')}\n`,
  };
}

/** One numbered list for <Steps>. Each step is Markdown; extra lines are indented under it. */
function steps(items: string[]): string {
  const list = items.map((item, index) => {
    const [first = '', ...rest] = item.split('\n');
    const tail = rest.length > 0 ? `\n${indent(rest.join('\n'))}` : '';
    return `${index + 1}. ${first}${tail}`;
  });
  return `<Steps>\n\n${list.join('\n\n')}\n\n</Steps>`;
}

function storeTab(ctx: TemplateContext, link: { store: string; label: string; url: string }): string {
  const info = storeInfo(link.store);
  const body = steps([
    `Open the ${escapeMd(link.label)} page:\n\n${linkButton(link.url, `Open ${link.label}`, { icon: info.icon, iconPlacement: 'start' })}`,
    `Select **${escapeMd(info.action)}**.`,
    `Read the permissions the browser shows, then confirm. ${mdLink('Each permission is explained here', pageUrl(ctx, 'permissions'))}.`,
  ]);
  return `<TabItem label=${jsxString(link.label)} icon="${info.icon}">\n\n${body}\n\n</TabItem>`;
}

function manualTabs(ctx: TemplateContext, details: ExtensionDetails, manifest: ManifestInfo | undefined): string {
  const folder = details.sourceFolder ?? manifest?.folder ?? '';
  const folderText = folder === '' ? 'the project folder (the one with `manifest.json`)' : `the \`${folder}\` folder`;
  const getSource = `Download or clone the source code from ${mdLink('the repository', ctx.project.repoUrl)}:\n\n${codeBlock(`git clone ${repoBase(ctx)}.git`)}`;
  const chromium = (browser: string, page: string, icon: ExtensionIcon) => {
    const body = steps([
      getSource,
      `Open \`${page}\` in ${browser}.`,
      'Turn on **Developer mode**.',
      `Select **Load unpacked** and choose ${folderText}.`,
    ]);
    return `<TabItem label=${jsxString(browser)} icon="${icon}">\n\n${body}\n\n</TabItem>`;
  };
  const tabs = [
    chromium('Chrome', 'chrome://extensions', 'chrome'),
    chromium('Microsoft Edge', 'edge://extensions', 'edge'),
  ];
  const firefoxOk = manifest ? manifest.gecko || manifest.manifestVersion === 2 : false;
  if (firefoxOk) {
    const manifestPath = manifest?.path ?? 'manifest.json';
    const body = steps([
      getSource,
      'Open `about:debugging#/runtime/this-firefox` in Firefox.',
      `Select **Load Temporary Add-on** and choose \`${manifestPath}\`.`,
    ]);
    tabs.push(`<TabItem label="Firefox" icon="firefox">\n\n${body}\n\n</TabItem>`);
  }
  const notes = [
    asideBlock(
      'note',
      'Updates',
      firefoxOk
        ? 'An extension loaded from source does not update by itself. Firefox removes a temporary add-on when it restarts.'
        : 'An extension loaded from source does not update by itself.',
    ),
  ];
  return `<Tabs syncKey="pp-browser">\n${tabs.join('\n')}\n</Tabs>\n\n${notes.join('\n\n')}`;
}

function installPage(ctx: TemplateContext, details: ExtensionDetails, manifest: ManifestInfo | undefined): PageSpec {
  const { project } = ctx;
  const stores = project.storeLinks ?? [];
  const components = new Set(['Aside', 'LinkButton', 'Steps', 'TabItem', 'Tabs']);
  const parts: string[] = [];

  if (stores.length > 0) {
    parts.push(
      '## From a store',
      'Pick your browser. Store installs update by themselves.',
      `<Tabs syncKey="pp-store">\n${stores.map(link => storeTab(ctx, link)).join('\n')}\n</Tabs>`,
    );
  }
  const manual = details.manualInstall ?? stores.length === 0;
  if (manual) {
    parts.push(
      '## From source',
      stores.length > 0
        ? 'Use this to try changes before they reach the stores.'
        : `${escapeMd(project.name)} is not in a store yet. Load it from source instead.`,
      manualTabs(ctx, details, manifest),
    );
  }
  if (project.install?.url) {
    parts.push(linkButton(project.install.url, 'Download', { icon: 'download', iconPlacement: 'start' }));
  }
  if (project.install?.notes) parts.push(escapeMd(project.install.notes));
  parts.push(
    '## Before you install',
    asideBlock(
      'tip',
      'Know what it can access',
      `Read ${mdLink('the permissions page', pageUrl(ctx, 'permissions'))} and ${mdLink('the privacy policy', pageUrl(ctx, 'privacy'))}.`,
    ),
  );
  return {
    slug: 'install',
    title: 'Install',
    description: `How to install ${project.name}.`,
    order: ORDER.install,
    format: 'mdx',
    body: `${importComponents(components)}\n\n${parts.join('\n\n')}\n`,
  };
}

function screenshotsPage(ctx: TemplateContext, shots: Shot[], assets: PageAsset[]): PageSpec {
  const { project } = ctx;
  const body =
    shots.length === 0
      ? `${importComponents(['Aside'])}\n\n${asideBlock('note', 'No screenshots yet', `Screenshots of ${escapeMd(project.name)} will appear here. Add them as \`screenshots\` in site.config.json.`)}\n`
      : `${importComponents(['CardGrid'])}\n\n<CardGrid>\n${shots.map(figure).join('\n')}\n</CardGrid>\n`;
  return {
    slug: 'screenshots',
    title: 'Screenshots',
    description: `Pictures of ${project.name} in use.`,
    order: ORDER.screenshots,
    format: 'mdx',
    body,
    assets,
  };
}

/** Inline code that is safe in a Markdown table cell. */
function code(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length));
  const ticks = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${text.replace(/\|/g, '\\|')}${pad}${ticks}`;
}

function row(cells: string[]): string {
  return `| ${cells.join(' | ')} |`;
}

function permissionsPage(
  ctx: TemplateContext,
  details: ExtensionDetails,
  manifest: ManifestInfo | undefined,
): PageSpec {
  const { project } = ctx;
  const name = escapeMd(project.name);
  const legalList = project.legal?.permissions;
  const legalReasons = new Map<string, string>();
  const legalReviewed = Array.isArray(legalList);
  if (Array.isArray(legalList)) for (const item of legalList) legalReasons.set(item.name, item.reason);

  let review = false;
  const reasonFor = (permission: string): string => {
    const reason = legalReasons.get(permission) ?? details.permissionReasons[permission];
    if (reason !== undefined) return escapeMd(reason);
    review = true;
    return NEEDS_REVIEW_CELL;
  };
  const table = (names: string[], explain: (item: string) => string, first: string): string =>
    [
      row([first, 'What it allows', `Why ${name} needs it`]),
      row(['---', '---', '---']),
      ...names.map(item => row([code(item), escapeMd(explain(item)), reasonFor(item)])),
    ].join('\n');

  const sections: string[] = [];
  if (manifest) {
    const manifestFile = resolveInRepo(ctx.projectRoot, manifest.path);
    const sourceLink = mdLink(
      manifest.path,
      blobUrlFor(ctx, manifestFile) ??
        `${repoBase(ctx)}/blob/HEAD/${[project.path, manifest.path].filter(Boolean).join('/')}`,
    );
    sections.push(
      `Browsers ask you to allow these when you install ${name}. This list is read from ${sourceLink}.`,
      '## Permissions',
      manifest.permissions.length > 0
        ? table(manifest.permissions, explainPermission, 'Permission')
        : `None. ${name} asks for no API permissions.`,
      '## Site access',
      manifest.hostPermissions.length > 0
        ? table(manifest.hostPermissions, explainHost, 'Sites')
        : `None. ${name} asks for no access to websites.`,
    );
    const optional = [...manifest.optionalPermissions, ...manifest.optionalHostPermissions];
    if (optional.length > 0) {
      sections.push(
        '## Optional permissions',
        `${name} asks for these only when you turn on a feature that needs them. You can say no.`,
        table(
          optional,
          item => (item.includes('://') || item === '<all_urls>' ? explainHost(item) : explainPermission(item)),
          'Permission',
        ),
      );
    }
    if (manifest.contentScriptMatches.length > 0) {
      sections.push(
        '## Where it runs in pages',
        `${name} adds its own script to pages that match these patterns.`,
        [
          row(['Pattern', 'Meaning']),
          row(['---', '---']),
          ...manifest.contentScriptMatches.map(item => row([code(item), escapeMd(explainMatch(item))])),
        ].join('\n'),
      );
    }
    const declared = new Set([
      ...manifest.permissions,
      ...manifest.hostPermissions,
      ...manifest.optionalPermissions,
      ...manifest.optionalHostPermissions,
    ]);
    const extra = [...legalReasons.keys()].filter(item => !declared.has(item));
    if (extra.length > 0) {
      review = true;
      sections.push(
        aside(
          'caution',
          'Needs review',
          `The privacy data lists ${extra.map(code).join(', ')}, but the manifest does not ask for it. One of them is out of date.`,
        ),
      );
    }
  } else if (legalReviewed && legalList.length > 0) {
    review = true;
    sections.push(
      `Browsers ask you to allow these when you install ${name}.`,
      aside(
        'caution',
        'Needs review',
        'No manifest.json was found, so this list comes from the privacy data and has not been checked against the manifest.',
      ),
      '## Permissions',
      table(
        legalList.map(item => item.name),
        item => (item.includes('://') || item === '<all_urls>' ? explainHost(item) : explainPermission(item)),
        'Permission',
      ),
    );
  } else if (legalReviewed) {
    review = true;
    sections.push(
      aside(
        'caution',
        'Needs review',
        `The privacy data says ${name} asks for no permissions, but no manifest.json was found to check it.`,
      ),
    );
  } else {
    review = true;
    sections.push(
      aside(
        'caution',
        'Needs review',
        'The permissions have not been checked yet. No manifest.json was found and the privacy data does not list them.',
      ),
    );
  }

  const intro: string[] = [];
  if (review && manifest) {
    intro.push(
      aside('caution', 'Parts of this page need review', 'Rows marked "Needs review" have no reason written yet.'),
    );
  }
  sections.push(
    '## Your data',
    `What ${name} does with data is in ${mdLink('the privacy policy', pageUrl(ctx, 'privacy'))}.`,
  );
  return {
    slug: 'permissions',
    title: 'Permissions explained',
    label: 'Permissions',
    description: `What each permission of ${project.name} allows, and why it is needed.`,
    order: ORDER.permissions,
    body: `${[...intro, ...sections].join('\n\n')}\n`,
  };
}

function releasesPage(ctx: TemplateContext): PageSpec {
  return {
    slug: 'changelog',
    title: 'Changelog',
    description: `Changes in each release of ${ctx.project.name}.`,
    order: ORDER.changelog,
    body: `The release notes are on ${mdLink('GitHub Releases', `${repoBase(ctx)}/releases`)}.\n`,
  };
}

function legalMissingPage(ctx: TemplateContext, kind: 'privacy' | 'terms'): PageSpec {
  const title = kind === 'privacy' ? 'Privacy policy' : 'Terms of use';
  return {
    slug: kind,
    title,
    description: `${title} for ${ctx.project.name}.`,
    order: kind === 'privacy' ? ORDER.privacy : ORDER.terms,
    body: `${[
      aside(
        'caution',
        'Needs review',
        `This page has not been written yet. Its facts must come from the code. Add \`legal\` for this project in site.config.json.`,
      ),
      `Questions go to ${mdLink('the project issue tracker', supportUrl(ctx))}.`,
    ].join('\n\n')}\n`,
  };
}

function supportPageMdx(ctx: TemplateContext, manifest: ManifestInfo | undefined): PageSpec {
  const { project } = ctx;
  const issues = supportUrl(ctx);
  const version = manifest?.version ? ` (the current version is ${escapeMd(manifest.version)})` : '';
  const parts = [
    `To ask a question or report a problem with ${escapeMd(project.name)}, open an issue on GitHub.`,
    linkButton(issues, 'Open the issue tracker', { icon: 'github', iconPlacement: 'start' }),
    '## Report a problem',
    steps([
      `Check ${mdLink('the changelog', pageUrl(ctx, 'changelog'))}. The problem may be fixed in a newer version${version}.`,
      `Search ${mdLink('the open issues', issues)}. Someone may have reported it already.`,
      'Open a new issue. Say which browser and which extension version you use, the steps that show the problem, and what you expected.',
    ]),
    asideBlock(
      'tip',
      'Find the extension version',
      'Open the extensions page of your browser (`chrome://extensions`, `edge://extensions` or `about:addons`) and look at the details of the extension.',
    ),
    '## Data and privacy questions',
    `Read ${mdLink('the privacy policy', pageUrl(ctx, 'privacy'))} and ${mdLink('the permissions page', pageUrl(ctx, 'permissions'))} first.`,
  ];
  return {
    slug: 'support',
    title: 'Support',
    description: `How to get help with ${project.name}.`,
    order: ORDER.support,
    format: 'mdx',
    body: `${importComponents(['Aside', 'LinkButton', 'Steps'])}\n\n${parts.join('\n\n')}\n`,
  };
}

export function pages(ctx: TemplateContext): PageSpec[] {
  const details = readExtensionDetails(ctx.project);
  const manifest = readManifest(ctx, details.manifest);
  const changelog = changelogPage(ctx, ORDER.changelog);
  const docs = docsPages(ctx, ORDER.docs);
  const { shots, assets } = screenshots(ctx);
  const shared: Shared = { details, manifest, changelog, firstDocSlug: docs[0]?.slug };

  return [
    homePage(ctx, shared, shots),
    featuresPage(ctx, details),
    installPage(ctx, details, manifest),
    screenshotsPage(ctx, shots, assets),
    permissionsPage(ctx, details, manifest),
    ...docs,
    changelog ?? releasesPage(ctx),
    privacyPage(ctx, ORDER.privacy) ?? legalMissingPage(ctx, 'privacy'),
    termsPage(ctx, ORDER.terms) ?? legalMissingPage(ctx, 'terms'),
    supportPageMdx(ctx, manifest),
  ];
}
