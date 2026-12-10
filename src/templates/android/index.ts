/**
 * Page set for Android apps (type 'android').
 *
 * Required pages (contract 2026-12-09): home, download, screenshots, permissions, privacy, terms.
 * A changelog is added when project.changelogFile is set, and docs pages when project.docsDir is set.
 *
 * Pages and slugs:
 *   ""             Home: summary, version and Android badges, buttons, feature cards,
 *                  get started steps and cards for the other pages (MDX).
 *   "download"     Requirements, then one tab per store link with install steps (MDX).
 *   "screenshots"  Gallery of cards, each with the image, its alt text and caption (MDX).
 *   "permissions"  Every permission with what it allows, how Android grants it and why
 *                  the app needs it. Names come from AndroidManifest.xml; reasons come from
 *                  project.legal.permissions. A missing reason shows "Needs review" (Markdown).
 *   "docs/..."     Pages from project.docsDir.
 *   "changelog"    Rendered from project.changelogFile.
 *   "privacy", "terms"  From project.legal. Without legal data, a "needs review" notice.
 *
 * project.details shape (every field is optional; unknown fields are rejected):
 *   {
 *     "manifest": "app/src/main/AndroidManifest.xml",  // default: searched in common places
 *     "gradle": "app/build.gradle.kts",                // default: searched in common places
 *     "packageName": "com.example.steplog",            // default: Gradle applicationId or manifest package
 *     "minSdk": 26, "targetSdk": 35,                   // default: Gradle file, then manifest uses-sdk
 *     "version": "1.2.0",                              // default: Gradle versionName, then manifest
 *     "features": ["Text", { "title": "T", "description": "D" }]
 *   }
 * Paths in details are relative to the project folder (ctx.projectRoot).
 */
import { basename, relative } from 'node:path';
import { aside, escapeMd, mdLink } from '../../build/markdown.ts';
import { isNeedsReview, type PermissionItem, type StoreLink, TYPE_LABELS } from '../../config/types.ts';
import {
  assetUrl,
  changelogPage,
  docsPages,
  pageUrl,
  privacyPage,
  projectLinks,
  resolveInRepo,
  supportUrl,
  termsPage,
} from '../shared.ts';
import type { PageAsset, PageSpec, TemplateContext } from '../types.ts';
import { type AppFacts, androidVersion, readAndroidDetails, readAppFacts } from './details.ts';
import {
  type AndroidIcon,
  badge,
  card,
  codeBlock,
  figure,
  importComponents,
  inlineCode,
  jsxString,
  latestRelease,
  linkButton,
  linkCard,
  steps,
} from './mdx.ts';
import { KIND_LABELS, normalizePermission, permissionDocsUrl, permissionInfo, shortPermission } from './permissions.ts';

const NEEDS_REVIEW_TEXT = 'Needs review';

type StoreKind = 'play' | 'fdroid' | 'apk' | 'other';

interface DownloadOption {
  label: string;
  url: string;
  kind: StoreKind;
}

function storeKind(store: string): StoreKind {
  const key = store.toLowerCase().replace(/[^a-z]/g, '');
  if (key === 'play' || key === 'googleplay' || key === 'playstore') return 'play';
  if (key === 'fdroid') return 'fdroid';
  if (['github', 'gitlab', 'codeberg', 'apk', 'releases'].includes(key)) return 'apk';
  return 'other';
}

function downloadOptions(ctx: TemplateContext): DownloadOption[] {
  const options: DownloadOption[] = (ctx.project.storeLinks ?? []).map((link: StoreLink) => ({
    label: link.label,
    url: link.url,
    kind: storeKind(link.store),
  }));
  const url = ctx.project.install?.url;
  if (url && !options.some(option => option.url === url)) {
    options.push({ label: 'Download the APK', url, kind: 'apk' });
  }
  return options;
}

function iconFor(kind: StoreKind): AndroidIcon {
  if (kind === 'apk') return 'download';
  return 'external';
}

function installSteps(option: DownloadOption, name: string): string[] {
  const open = `Open ${mdLink(option.label, option.url)}.`;
  switch (option.kind) {
    case 'play':
      return [open, 'Select **Install**.', `Open ${name} from your app list.`];
    case 'fdroid':
      return [
        'Install the F-Droid app if you do not have it yet.',
        open,
        'Select **Install**. F-Droid keeps the app up to date.',
        `Open ${name} from your app list.`,
      ];
    case 'apk':
      return [
        open,
        'Download the file that ends in `.apk`. On a release page it is under **Assets**.',
        'Open the downloaded file on your phone.',
        'If Android asks, allow your browser or file app to install unknown apps. You can turn this off again after the install.',
        'Select **Install**, then open the app.',
      ];
    default:
      return [open, 'Follow the steps on that page to install the app.', `Open ${name} from your app list.`];
  }
}

function minAndroidText(facts: AppFacts): string | undefined {
  return facts.minSdk === undefined ? undefined : `${androidVersion(facts.minSdk)} or later`;
}

function homePage(ctx: TemplateContext, facts: AppFacts, pageSet: PageSpec[], changelog?: PageSpec): PageSpec {
  const { project } = ctx;
  const name = escapeMd(project.name);
  const used = ['LinkButton'];
  const parts: string[] = [escapeMd(project.summary)];

  const badges = [badge(TYPE_LABELS[project.type])];
  if (facts.version) badges.push(badge(`Version ${facts.version}`, 'success'));
  const release = changelog ? latestRelease(changelog.body) : undefined;
  if (release && !facts.version) badges.push(badge(`Latest release: ${release}`, 'success'));
  const minAndroid = minAndroidText(facts);
  if (minAndroid) badges.push(badge(`Needs ${minAndroid}`, 'note'));
  used.push('Badge');
  parts.push(badges.join(' '));

  parts.push(
    [
      linkButton(pageUrl(ctx, 'download'), `Download ${project.name}`, { icon: 'download', iconPlacement: 'start' }),
      linkButton(project.repoUrl, 'Source code', { variant: 'secondary', icon: 'github', iconPlacement: 'start' }),
    ].join('\n'),
  );

  if (facts.features.length > 0) {
    used.push('Card', 'CardGrid');
    const cards = facts.features.map(feature =>
      card(feature.title, feature.description ? escapeMd(feature.description) : '', 'approve-check'),
    );
    parts.push('## Features', `<CardGrid>\n\n${cards.join('\n\n')}\n\n</CardGrid>`);
  }

  const options = downloadOptions(ctx);
  const first = options[0];
  const start = [
    first
      ? `Get the app from ${mdLink(first.label, first.url)}. The ${mdLink('download page', pageUrl(ctx, 'download'))} has every option.`
      : `See the ${mdLink('download page', pageUrl(ctx, 'download'))}.`,
    `Open ${name} on your phone.`,
  ];
  const runtimeCount = (facts.permissions ?? []).filter(item => permissionInfo(item)?.kind === 'runtime').length;
  start.push(
    runtimeCount > 0
      ? `Allow the permissions it asks for. The ${mdLink('permissions page', pageUrl(ctx, 'permissions'))} explains each one.`
      : `Read the ${mdLink('permissions page', pageUrl(ctx, 'permissions'))} to see what the app can access.`,
  );
  used.push('Steps');
  parts.push('## Get started', steps(start));

  const more = pageSet
    .filter(page => page.slug !== '' && !page.slug.startsWith('docs/'))
    .map(page => linkCard(page.title, pageUrl(ctx, page.slug), page.description));
  if (more.length > 0) {
    used.push('CardGrid', 'LinkCard');
    parts.push(`## More about ${name}`, `<CardGrid>\n\n${more.join('\n\n')}\n\n</CardGrid>`);
  }

  if (facts.packageName) parts.push(`Package name: ${inlineCode(facts.packageName)}`);
  parts.push('## Links', projectLinks(ctx));

  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    order: 0,
    format: 'mdx',
    body: `${importComponents(used)}\n\n${parts.join('\n\n')}\n`,
  };
}

function downloadPage(ctx: TemplateContext, facts: AppFacts): PageSpec {
  const { project } = ctx;
  const name = escapeMd(project.name);
  const used = new Set<string>();
  const parts: string[] = [];

  const requirements = ['An Android phone or tablet.'];
  const minAndroid = minAndroidText(facts);
  requirements.push(
    minAndroid ? `${minAndroid}.` : 'The lowest supported Android version is not stated in the app files yet.',
  );
  parts.push('## Requirements', requirements.map(line => `- ${line}`).join('\n'));

  const options = downloadOptions(ctx);
  parts.push('## Get the app');
  if (options.length === 0) {
    parts.push(
      aside(
        'caution',
        'No download link yet',
        `${name} has no published download yet. Watch ${mdLink('the source repository', project.repoUrl)} for the first release.`,
      ),
    );
  } else {
    used.add('LinkButton');
    used.add('Steps');
    parts.push(
      options
        .map((option, index) =>
          linkButton(option.url, option.label, {
            variant: index === 0 ? 'primary' : 'secondary',
            icon: iconFor(option.kind),
            iconPlacement: 'start',
          }),
        )
        .join('\n'),
    );
    if (options.length === 1 && options[0]) {
      parts.push('### Steps', steps(installSteps(options[0], name)));
    } else {
      used.add('Tabs');
      used.add('TabItem');
      const tabs = options.map(
        option =>
          `<TabItem label=${jsxString(option.label)} icon="${iconFor(option.kind)}">\n\n${steps(installSteps(option, name))}\n\n</TabItem>`,
      );
      parts.push(`<Tabs>\n\n${tabs.join('\n\n')}\n\n</Tabs>`);
    }
    if (options.some(option => option.kind === 'apk')) {
      parts.push(
        aside(
          'tip',
          'Download only from these links',
          'An APK from another site may be changed. Use the links on this page, which point to the official release.',
        ),
      );
    }
  }

  if (project.install?.commands && project.install.commands.length > 0) {
    const blocks = project.install.commands.map(item =>
      item.label ? `${escapeMd(item.label)}:\n\n${codeBlock(item.command)}` : codeBlock(item.command),
    );
    parts.push('## Install from the command line', blocks.join('\n\n'));
  }

  if (project.install?.notes) parts.push('## Notes', escapeMd(project.install.notes));
  parts.push(
    '## After you install',
    `Read ${mdLink('what each permission is for', pageUrl(ctx, 'permissions'))}. To get help, ${mdLink('open an issue', supportUrl(ctx))}.`,
  );

  const imports = used.size > 0 ? `${importComponents([...used])}\n\n` : '';
  return {
    slug: 'download',
    title: 'Download',
    description: `How to download and install ${project.name} on Android.`,
    order: 10,
    format: 'mdx',
    body: `${imports}${parts.join('\n\n')}\n`,
  };
}

function screenshotsPage(ctx: TemplateContext): PageSpec {
  const { project } = ctx;
  const shots = project.screenshots ?? [];
  const description = `Screenshots of ${project.name} on Android.`;
  if (shots.length === 0) {
    return {
      slug: 'screenshots',
      title: 'Screenshots',
      description,
      order: 20,
      body: `${aside('note', 'No screenshots yet', `Screenshots of ${escapeMd(project.name)} will appear here after they are added to the project.`)}\n`,
    };
  }
  const assets: PageAsset[] = [];
  const cards = shots.map((shot, index) => {
    let src = shot.src;
    if (!/^https:\/\//.test(shot.src)) {
      const from = resolveInRepo(ctx.repoRoot, shot.src);
      const to = `${project.slug}/screenshots/${index + 1}-${basename(from)}`;
      assets.push({ from, to });
      src = assetUrl(ctx, to);
    }
    return card(shot.caption ?? `Screenshot ${index + 1}`, figure(encodeURI(src), shot.alt), 'seti:image');
  });
  return {
    slug: 'screenshots',
    title: 'Screenshots',
    description,
    order: 20,
    format: 'mdx',
    assets,
    body: `${importComponents(['Card', 'CardGrid'])}\n\n${escapeMd(`${shots.length} screenshot${shots.length === 1 ? '' : 's'} of ${project.name}.`)}\n\n<CardGrid>\n\n${cards.join('\n\n')}\n\n</CardGrid>\n`,
  };
}

interface PermissionRow {
  name: string;
  reason: string | undefined;
  inManifest: boolean | undefined;
}

function permissionRows(facts: AppFacts, declared: PermissionItem[]): PermissionRow[] {
  const reasons = new Map(declared.map(item => [normalizePermission(item.name), item.reason]));
  if (facts.permissions === undefined) {
    return declared.map(item => ({ name: item.name, reason: item.reason, inManifest: undefined }));
  }
  const rows: PermissionRow[] = facts.permissions.map(name => ({
    name,
    reason: reasons.get(normalizePermission(name)),
    inManifest: true,
  }));
  const inManifest = new Set(facts.permissions.map(normalizePermission));
  for (const item of declared) {
    if (!inManifest.has(normalizePermission(item.name))) {
      rows.push({ name: item.name, reason: item.reason, inManifest: false });
    }
  }
  return rows;
}

function cell(text: string): string {
  return escapeMd(text).replace(/\r?\n/g, ' ');
}

function permissionsPage(ctx: TemplateContext, facts: AppFacts): PageSpec {
  const { project } = ctx;
  const name = escapeMd(project.name);
  const legalPermissions = project.legal?.permissions;
  const reasonsReviewed = legalPermissions !== undefined && !isNeedsReview(legalPermissions);
  const declared = reasonsReviewed ? legalPermissions : [];
  const rows = permissionRows(facts, declared);
  const parts: string[] = [];

  if (facts.manifestPath) {
    const repoRel = relative(ctx.repoRoot, resolveInRepo(ctx.projectRoot, facts.manifestPath)).replace(/\\/g, '/');
    const blobUrl = `${project.repoUrl.replace(/\/+$/, '')}/blob/HEAD/${repoRel.split('/').map(encodeURIComponent).join('/')}`;
    parts.push(`This list comes from the app's manifest file, ${mdLink(repoRel, blobUrl)}.`);
  } else {
    parts.push(
      aside(
        'caution',
        NEEDS_REVIEW_TEXT,
        "The app's AndroidManifest.xml was not read, so this list comes from the project data only. Check it against the manifest.",
      ),
    );
  }
  if (!reasonsReviewed) {
    parts.push(
      aside(
        'caution',
        NEEDS_REVIEW_TEXT,
        'The reasons for these permissions have not been checked against the code yet. Do not rely on them until they are reviewed.',
      ),
    );
  }

  if (rows.length === 0) {
    parts.push(`${name} asks for no permissions.`);
  } else {
    const header = ['Permission', 'What it allows', 'How Android grants it', 'Why the app needs it'];
    const lines = [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`];
    for (const row of rows) {
      const info = permissionInfo(row.name);
      const docs = permissionDocsUrl(row.name);
      const label = shortPermission(row.name);
      const nameCell = docs ? mdLink(label, docs) : cell(label);
      const reason = row.reason === undefined || isNeedsReview(row.reason) ? NEEDS_REVIEW_TEXT : row.reason;
      lines.push(
        `| ${nameCell} | ${cell(info?.allows ?? NEEDS_REVIEW_TEXT)} | ${cell(info ? KIND_LABELS[info.kind] : NEEDS_REVIEW_TEXT)} | ${cell(reason)} |`,
      );
    }
    parts.push('## Permissions', lines.join('\n'));

    const missing = rows.filter(row => row.inManifest === false).map(row => shortPermission(row.name));
    if (missing.length > 0) {
      parts.push(
        aside(
          'caution',
          NEEDS_REVIEW_TEXT,
          `These permissions are in the project data but not in the manifest: ${missing.map(cell).join(', ')}. Check whether the app still uses them.`,
        ),
      );
    }
  }

  parts.push(
    '## How permissions work on Android',
    [
      `- ${KIND_LABELS.runtime}: Android shows a prompt, and you can say no. The app keeps working without features that need it.`,
      `- ${KIND_LABELS.install}: low-risk access that Android grants without a prompt.`,
      `- ${KIND_LABELS.special}: access you turn on yourself in the system settings.`,
    ].join('\n'),
    'To see or change what the app can use, open **Settings**, then **Apps**, then the app, then **Permissions**.',
  );
  if (project.legal) {
    parts.push(`What happens to your data is in ${mdLink('the privacy policy', pageUrl(ctx, 'privacy'))}.`);
  }

  return {
    slug: 'permissions',
    title: 'Permissions',
    description: `Each Android permission ${project.name} asks for, and why.`,
    order: 30,
    body: `${parts.join('\n\n')}\n`,
  };
}

function missingLegalPage(ctx: TemplateContext, slug: 'privacy' | 'terms'): PageSpec {
  const { project } = ctx;
  const title = slug === 'privacy' ? 'Privacy policy' : 'Terms of use';
  return {
    slug,
    title,
    description: `${title} for ${project.name}.`,
    order: slug === 'privacy' ? 90 : 91,
    body: [
      aside(
        'caution',
        NEEDS_REVIEW_TEXT,
        `The ${title.toLowerCase()} for ${escapeMd(project.name)} has not been written from the code yet. Do not rely on this page until it is reviewed.`,
      ),
      `Questions go to ${mdLink('the project issue tracker', supportUrl(ctx))}.`,
      '',
    ].join('\n\n'),
  };
}

export function pages(ctx: TemplateContext): PageSpec[] {
  const details = readAndroidDetails(ctx.project.slug, ctx.project.details);
  const facts = readAppFacts(ctx, details);
  const changelog = changelogPage(ctx);
  const rest: PageSpec[] = [
    downloadPage(ctx, facts),
    screenshotsPage(ctx),
    permissionsPage(ctx, facts),
    ...docsPages(ctx),
    ...(changelog ? [changelog] : []),
    privacyPage(ctx) ?? missingLegalPage(ctx, 'privacy'),
    termsPage(ctx) ?? missingLegalPage(ctx, 'terms'),
  ];
  return [homePage(ctx, facts, rest, changelog), ...rest];
}
