import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { aside, escapeMd, mdLink } from '../../build/markdown.ts';
import { isNeedsReview, type LegalData, TYPE_LABELS } from '../../config/types.ts';
import {
  changelogPage,
  docsPages,
  pageUrl,
  privacyPage,
  projectLinks,
  resolveInRepo,
  screenshotsMarkdown,
  supportUrl,
  termsPage,
} from '../shared.ts';
import type { PageSpec, TemplateContext } from '../types.ts';
import { MANAGERS } from './managers.ts';
import { describeMatch, grantReason, normalizeGrant, parseMetadata, type UserscriptMeta } from './metadata.ts';

/**
 * Page set for userscripts (type 'userscript').
 *
 * Pages (contract 2026-12-09): home, install, supported sites, changelog and
 * privacy. It also adds "permissions" when the grants are known, "screenshots"
 * when there are any, docs pages from docsDir, and terms when legal is set.
 *
 * project.details shape (all fields optional):
 *
 *   {
 *     "scriptFile": "plain-reader.user.js",
 *     "installUrl": "https://example.org/plain-reader.user.js",
 *     "features": ["Hides ads", { "title": "Large text", "description": "Sets 1.25rem body text." }],
 *     "supportedSites": ["example.com", { "site": "news.example.org", "url": "https://news.example.org", "notes": "Articles only." }]
 *   }
 *
 * - scriptFile: path of the .user.js file, relative to the project folder.
 *   Without it, a single *.user.js file at the top of the project folder is used.
 *   The metadata block gives the version, @match/@include/@exclude patterns,
 *   @grant permissions and @connect hosts.
 * - installUrl: the install link. Fallbacks, in order: project.install.url,
 *   @downloadURL, @installURL, then a greasyfork, openuserjs or github store link.
 * - features: strings, or objects with a title and an optional description.
 * - supportedSites: site names, or objects with a site, an optional https URL and notes.
 *
 * When the metadata asks for permissions or hosts that project.legal does not
 * list, the privacy and permissions pages show a "needs review" notice.
 */

export interface Feature {
  title: string;
  description?: string;
}

export interface SupportedSite {
  site: string;
  url?: string;
  notes?: string;
}

export interface UserscriptDetails {
  scriptFile?: string;
  installUrl?: string;
  features: Feature[];
  supportedSites: SupportedSite[];
}

const STARLIGHT = '@astrojs/starlight/components';
const INSTALL_STORES = ['greasyfork', 'openuserjs', 'github'];

function fail(ctx: TemplateContext, message: string): never {
  throw new Error(`${ctx.project.slug}: details.${message}`);
}

function checkUrl(ctx: TemplateContext, field: string, value: unknown): string {
  if (typeof value !== 'string' || !/^https?:\/\/\S+$/.test(value)) {
    fail(ctx, `${field} must be an http or https URL`);
  }
  return value;
}

function optionalText(ctx: TemplateContext, field: string, value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') fail(ctx, `${field} must be a non-empty string`);
  return value;
}

/** Validate project.details for this template. Unknown keys are an error. */
export function readDetails(ctx: TemplateContext): UserscriptDetails {
  const raw = ctx.project.details ?? {};
  const known = ['scriptFile', 'installUrl', 'features', 'supportedSites'];
  for (const key of Object.keys(raw)) {
    if (!known.includes(key)) fail(ctx, `${key} is not a userscript field (allowed: ${known.join(', ')})`);
  }
  const details: UserscriptDetails = {
    scriptFile: optionalText(ctx, 'scriptFile', raw.scriptFile),
    installUrl: raw.installUrl === undefined ? undefined : checkUrl(ctx, 'installUrl', raw.installUrl),
    features: [],
    supportedSites: [],
  };
  if (raw.features !== undefined) {
    if (!Array.isArray(raw.features)) fail(ctx, 'features must be a list');
    details.features = raw.features.map((item: unknown, index: number): Feature => {
      if (typeof item === 'string' && item.trim() !== '') return { title: item };
      if (typeof item === 'object' && item !== null) {
        const record = item as Record<string, unknown>;
        const title = optionalText(ctx, `features[${index}].title`, record.title);
        if (title === undefined) fail(ctx, `features[${index}].title is required`);
        return { title, description: optionalText(ctx, `features[${index}].description`, record.description) };
      }
      return fail(ctx, `features[${index}] must be a string or an object with a title`);
    });
  }
  if (raw.supportedSites !== undefined) {
    if (!Array.isArray(raw.supportedSites)) fail(ctx, 'supportedSites must be a list');
    details.supportedSites = raw.supportedSites.map((item: unknown, index: number): SupportedSite => {
      if (typeof item === 'string' && item.trim() !== '') return { site: item };
      if (typeof item === 'object' && item !== null) {
        const record = item as Record<string, unknown>;
        const site = optionalText(ctx, `supportedSites[${index}].site`, record.site);
        if (site === undefined) fail(ctx, `supportedSites[${index}].site is required`);
        return {
          site,
          url: record.url === undefined ? undefined : checkUrl(ctx, `supportedSites[${index}].url`, record.url),
          notes: optionalText(ctx, `supportedSites[${index}].notes`, record.notes),
        };
      }
      return fail(ctx, `supportedSites[${index}] must be a string or an object with a site`);
    });
  }
  return details;
}

/** Find and parse the script's metadata block. Undefined when there is no script. */
export function readMeta(ctx: TemplateContext, details: UserscriptDetails): UserscriptMeta | undefined {
  let file: string | undefined;
  if (details.scriptFile) {
    file = resolveInRepo(ctx.projectRoot, details.scriptFile);
    if (!existsSync(file)) fail(ctx, `scriptFile not found: ${details.scriptFile}`);
  } else if (existsSync(ctx.projectRoot) && statSync(ctx.projectRoot).isDirectory()) {
    const found = readdirSync(ctx.projectRoot).filter(name => name.toLowerCase().endsWith('.user.js'));
    if (found.length === 1 && found[0]) file = resolveInRepo(ctx.projectRoot, found[0]);
  }
  if (!file) return undefined;
  const meta = parseMetadata(readFileSync(file, 'utf8'));
  if (!meta) fail(ctx, `scriptFile has no ==UserScript== metadata block: ${details.scriptFile ?? file}`);
  return meta;
}

interface InstallTarget {
  url: string;
  /** True when the link points straight at the .user.js file. */
  direct: boolean;
}

function installTarget(
  ctx: TemplateContext,
  details: UserscriptDetails,
  meta?: UserscriptMeta,
): InstallTarget | undefined {
  const store = ctx.project.storeLinks?.find(link => INSTALL_STORES.includes(link.store));
  const candidates = [details.installUrl, ctx.project.install?.url, meta?.downloadUrl, meta?.installUrl, store?.url];
  const url = candidates.find((value): value is string => typeof value === 'string' && /^https?:\/\/\S+$/.test(value));
  if (!url) return undefined;
  return { url, direct: /\.user\.js(\?.*)?$/i.test(url) };
}

/** A JSX attribute value as a JavaScript string literal. */
function attr(value: string): string {
  return `{${JSON.stringify(value)}}`;
}

/** Escape text for components that render their prop with set:html. */
function html(text: string): string {
  return text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

/** A Markdown table whose cells are already escaped Markdown. */
function rawTable(headers: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.map(cell => cell.replace(/(?<!\\)\|/g, '\\|')).join(' | ')} |`;
  return [line(headers), `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(line)].join('\n');
}

function realGrants(meta: UserscriptMeta): string[] {
  return [...new Set(meta.grants.filter(grant => grant !== 'none'))];
}

/**
 * Differences between the script's metadata and the legal facts in config.
 * Each entry is a plain sentence. Empty when they agree or when either side is unknown.
 */
export function codeMismatches(meta: UserscriptMeta | undefined, legal: LegalData | undefined): string[] {
  if (!meta || !legal) return [];
  const issues: string[] = [];
  if (!isNeedsReview(legal.permissions)) {
    const listed = new Set(legal.permissions.map(item => normalizeGrant(item.name)));
    const missing = realGrants(meta).filter(grant => !listed.has(normalizeGrant(grant)));
    if (missing.length > 0) {
      issues.push(
        `The script asks for ${missing.join(', ')}, but the policy does not list ${missing.length === 1 ? 'it' : 'them'}.`,
      );
    }
  }
  if (meta.connects.length > 0 && !isNeedsReview(legal.dataSent) && legal.dataSent.length === 0) {
    issues.push(`The script may send requests to ${meta.connects.join(', ')}, but the policy says no data is sent.`);
  }
  return issues;
}

function mismatchAside(issues: string[]): string {
  return aside(
    'caution',
    'Needs review: the policy and the code do not match',
    [...issues.map(issue => `- ${escapeMd(issue)}`), '', 'Check the script and update the privacy facts.'].join('\n'),
  );
}

function sitesCount(details: UserscriptDetails, meta?: UserscriptMeta): number {
  if (details.supportedSites.length > 0) return details.supportedSites.length;
  return meta ? meta.matches.length + meta.includes.length : 0;
}

function homePage(ctx: TemplateContext, details: UserscriptDetails, meta?: UserscriptMeta): PageSpec {
  const { project } = ctx;
  const name = escapeMd(project.name);
  const target = installTarget(ctx, details, meta);
  const imports = ['LinkButton'];
  if (details.features.length > 0) imports.push('Card', 'CardGrid');
  const parts: string[] = [`import { ${imports.sort().join(', ')} } from '${STARLIGHT}';`, escapeMd(project.summary)];

  const buttons: string[] = [];
  if (target) {
    buttons.push(
      `<LinkButton href=${attr(target.url)} icon="download" iconPlacement="start">Install ${name}</LinkButton>`,
    );
  }
  buttons.push(`<LinkButton href=${attr(pageUrl(ctx, 'install'))} variant="secondary">How to install</LinkButton>`);
  parts.push(buttons.join('\n'));

  if (details.features.length > 0) {
    const cards = details.features.map(feature => {
      const body = feature.description ? `\n\n${escapeMd(feature.description)}\n\n` : '';
      return `<Card title=${attr(html(feature.title))} icon="approve-check">${body}</Card>`;
    });
    parts.push('## Features', `<CardGrid>\n${cards.join('\n')}\n</CardGrid>`);
  }

  const glance = [`- Type: ${TYPE_LABELS[project.type]}`];
  if (meta?.version) glance.push(`- Version: ${escapeMd(meta.version)}`);
  const count = sitesCount(details, meta);
  glance.push(
    count > 0
      ? `- Runs on: ${mdLink(`${count} ${count === 1 ? 'site or pattern' : 'sites or patterns'}`, pageUrl(ctx, 'supported-sites'))}`
      : `- Runs on: ${mdLink('see supported sites', pageUrl(ctx, 'supported-sites'))}`,
  );
  if (meta) {
    const grants = realGrants(meta);
    glance.push(
      `- Permissions: ${mdLink(grants.length === 0 ? 'none' : grants.join(', '), pageUrl(ctx, 'permissions'))}`,
    );
  }
  if (project.license) glance.push(`- License: ${escapeMd(project.license)}`);
  parts.push('## At a glance', glance.join('\n'));

  parts.push(
    aside(
      'tip',
      'You need a userscript manager',
      `A userscript runs inside a free browser extension called a userscript manager. The ${mdLink('install page', pageUrl(ctx, 'install'))} shows which one to pick.`,
    ),
    '## Links',
    projectLinks(ctx),
  );

  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    format: 'mdx',
    order: 0,
    body: `${parts.join('\n\n')}\n`,
  };
}

function indent(text: string, spaces = 3): string {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map(line => (line === '' ? '' : `${pad}${line}`))
    .join('\n');
}

function managerTabs(meta?: UserscriptMeta): string {
  const usesOldApi = meta ? realGrants(meta).some(grant => grant.startsWith('GM_')) : false;
  const items = MANAGERS.map(manager => {
    const lines = [
      `<TabItem label=${attr(manager.name)}>`,
      '',
      `Works in ${escapeMd(manager.browsers)}${manager.note ? ` ${escapeMd(manager.note)}` : ''}`,
      '',
      `<LinkButton href=${attr(manager.url)} variant="secondary" icon="external">Get ${escapeMd(manager.name)}</LinkButton>`,
      '',
    ];
    if (manager.asyncApiOnly && usesOldApi) {
      lines.push(
        '<Aside type="caution" title="May not work">',
        '',
        `This script uses GM\\_ functions. ${escapeMd(manager.name)} supports only the newer GM. functions, so some features may not work. Violentmonkey or Tampermonkey is a safer choice.`,
        '',
        '</Aside>',
        '',
      );
    }
    lines.push('</TabItem>');
    return lines.join('\n');
  });
  return ['<Tabs syncKey="userscript-manager">', ...items, '</Tabs>'].join('\n');
}

function installPage(ctx: TemplateContext, details: UserscriptDetails, meta?: UserscriptMeta): PageSpec {
  const { project } = ctx;
  const name = escapeMd(project.name);
  const target = installTarget(ctx, details, meta);
  const usesAside = target === undefined || MANAGERS.some(manager => manager.asyncApiOnly);
  const imports = ['LinkButton', 'Steps', 'TabItem', 'Tabs'];
  if (usesAside) imports.push('Aside');
  const others = (project.storeLinks ?? []).filter(link => link.url !== target?.url);
  if (others.length > 0) imports.push('LinkCard');

  const step2 = target
    ? [
        `Install ${name}.`,
        '',
        `<LinkButton href=${attr(target.url)} icon="download" iconPlacement="start">Install ${name}</LinkButton>`,
        '',
        target.direct
          ? 'Your userscript manager opens and shows what the script can do.'
          : 'The script page opens. Click its install button. Your userscript manager then opens and shows what the script can do.',
      ].join('\n')
    : [
        `Install ${name}.`,
        '',
        '<Aside type="caution" title="No install link yet">',
        '',
        `There is no published install link yet. Check ${mdLink('the source repository', project.repoUrl)} for the script file.`,
        '',
        '</Aside>',
      ].join('\n');

  const steps = [
    `1. Install a userscript manager. It is a free browser extension that runs userscripts. Pick one for your browser:\n\n${indent(managerTabs(meta))}`,
    `2. ${indent(step2).trimStart()}`,
    `3. Check the details and click Install or Confirm in the manager. Then open ${mdLink('a supported site', pageUrl(ctx, 'supported-sites'))}. ${name} starts on its own.`,
  ];

  const parts: string[] = [
    `import { ${imports.sort().join(', ')} } from '${STARLIGHT}';`,
    `${name} runs inside a userscript manager. Installing takes three steps.`,
    `<Steps>\n\n${steps.join('\n\n')}\n\n</Steps>`,
  ];
  if (project.install?.notes) parts.push(escapeMd(project.install.notes));
  if (others.length > 0) {
    parts.push(
      '## Other places to get it',
      others.map(link => `<LinkCard title=${attr(html(link.label))} href=${attr(link.url)} />`).join('\n'),
    );
  }
  parts.push(
    '## Updates',
    'Your userscript manager checks for new versions on its own. To check now, open the manager dashboard and choose the update command.',
    '## Remove it',
    `Open the userscript manager dashboard, find ${name} and delete it. Its saved settings are deleted with it.`,
  );

  return {
    slug: 'install',
    title: 'Install',
    description: `How to install ${project.name} in a userscript manager.`,
    format: 'mdx',
    order: 10,
    body: `${parts.join('\n\n')}\n`,
  };
}

function sitesPage(ctx: TemplateContext, details: UserscriptDetails, meta?: UserscriptMeta): PageSpec {
  const name = escapeMd(ctx.project.name);
  const parts: string[] = [];
  const patterns = meta ? [...meta.matches, ...meta.includes] : [];

  if (details.supportedSites.length > 0) {
    parts.push(
      `${name} works on these sites.`,
      rawTable(
        ['Site', 'Notes'],
        details.supportedSites.map(site => [
          site.url ? mdLink(site.site, site.url) : escapeMd(site.site),
          site.notes ? escapeMd(site.notes) : '',
        ]),
      ),
    );
  }

  if (patterns.length > 0) {
    parts.push(
      '## Address patterns',
      `The script's metadata tells the userscript manager where to run ${name}.`,
      rawTable(
        ['Pattern', 'What it means'],
        patterns.map(pattern => [
          `\`${pattern.replace(/`/g, '')}\``,
          escapeMd(describeMatch(pattern) ?? 'A custom pattern.'),
        ]),
      ),
    );
  }

  if (meta && meta.excludes.length > 0) {
    parts.push(
      '## Where it does not run',
      meta.excludes.map(pattern => `- \`${pattern.replace(/`/g, '')}\``).join('\n'),
    );
  }

  if (parts.length === 0) {
    parts.push(
      aside(
        'caution',
        'Needs review',
        'The supported sites have not been listed yet. Check the @match lines in the script before you rely on this page.',
      ),
    );
  }

  parts.push(
    `To ask for a new site, ${mdLink('open an issue', supportUrl(ctx))} with a link to a page where ${name} should work.`,
  );

  return {
    slug: 'supported-sites',
    title: 'Supported sites',
    description: `Sites where ${ctx.project.name} runs.`,
    order: 20,
    body: `${parts.join('\n\n')}\n`,
  };
}

function permissionsPage(ctx: TemplateContext, meta?: UserscriptMeta): PageSpec | undefined {
  const { project } = ctx;
  const legal = project.legal;
  const name = escapeMd(project.name);
  const parts: string[] = [];

  if (meta) {
    const grants = realGrants(meta);
    if (grants.length === 0) {
      parts.push(`${name} asks for no special permissions. It runs like a normal script on the page.`);
    } else {
      parts.push(
        `${name} asks the userscript manager for these permissions. The manager shows them before you install.`,
        rawTable(
          ['Permission', 'Why it is needed'],
          grants.map(grant => {
            const fromPolicy =
              legal && !isNeedsReview(legal.permissions)
                ? legal.permissions.find(item => normalizeGrant(item.name) === normalizeGrant(grant))?.reason
                : undefined;
            const reason = fromPolicy ?? grantReason(grant) ?? 'Needs review.';
            return [`\`${grant.replace(/`/g, '')}\``, escapeMd(reason)];
          }),
        ),
      );
    }
    if (meta.connects.length > 0) {
      parts.push(
        '## Sites it can contact',
        'The script can send network requests only to these hosts:',
        meta.connects.map(host => `- \`${host.replace(/`/g, '')}\``).join('\n'),
      );
    } else if (grants.some(grant => normalizeGrant(grant) === 'GM_xmlhttpRequest')) {
      parts.push(
        aside(
          'caution',
          'Needs review',
          'The script can send network requests but lists no @connect hosts. The manager will ask you before each new host.',
        ),
      );
    }
  } else if (legal && !isNeedsReview(legal.permissions)) {
    if (legal.permissions.length === 0) {
      parts.push(`${name} asks for no special permissions.`);
    } else {
      parts.push(
        rawTable(
          ['Permission', 'Why it is needed'],
          legal.permissions.map(item => [`\`${item.name.replace(/`/g, '')}\``, escapeMd(item.reason)]),
        ),
      );
    }
  } else {
    return undefined;
  }

  const issues = codeMismatches(meta, legal);
  if (issues.length > 0) parts.push(mismatchAside(issues));
  parts.push(`Privacy details are in ${mdLink('the privacy policy', pageUrl(ctx, 'privacy'))}.`);

  return {
    slug: 'permissions',
    title: 'Permissions explained',
    label: 'Permissions',
    description: `What ${project.name} is allowed to do, and why.`,
    order: 30,
    body: `${parts.join('\n\n')}\n`,
  };
}

function screenshotsPage(ctx: TemplateContext): PageSpec | undefined {
  if (!ctx.project.screenshots || ctx.project.screenshots.length === 0) return undefined;
  const { body, assets } = screenshotsMarkdown(ctx);
  return {
    slug: 'screenshots',
    title: 'Screenshots',
    description: `Pictures of ${ctx.project.name} at work.`,
    order: 35,
    body: `${body}\n`,
    assets,
  };
}

function changelog(ctx: TemplateContext, meta?: UserscriptMeta): PageSpec {
  const page = changelogPage(ctx, 80);
  if (page) return page;
  const parts = ['No changelog has been published yet.'];
  if (meta?.version) parts.push(`The current version is ${escapeMd(meta.version)}.`);
  parts.push(
    `Every change is in ${mdLink('the commit history', `${ctx.project.repoUrl.replace(/\/+$/, '')}/commits`)}.`,
  );
  return {
    slug: 'changelog',
    title: 'Changelog',
    description: `Changes in each release of ${ctx.project.name}.`,
    order: 80,
    body: `${parts.join('\n\n')}\n`,
  };
}

function privacy(ctx: TemplateContext, meta?: UserscriptMeta): PageSpec {
  const page = privacyPage(ctx, 90);
  if (page) {
    const issues = codeMismatches(meta, ctx.project.legal);
    if (issues.length > 0) page.body = `${page.body.trimEnd()}\n\n${mismatchAside(issues)}\n`;
    return page;
  }
  return {
    slug: 'privacy',
    title: 'Privacy policy',
    description: `What data ${ctx.project.name} collects, stores and sends.`,
    order: 90,
    body: [
      aside(
        'caution',
        'Needs review',
        'The privacy facts for this script have not been written yet. Do not rely on this page until they are.',
      ),
      `Questions about privacy go to ${mdLink('the project issue tracker', supportUrl(ctx))}.`,
      '',
    ].join('\n\n'),
  };
}

export function pages(ctx: TemplateContext): PageSpec[] {
  const details = readDetails(ctx);
  const meta = readMeta(ctx, details);
  const list: (PageSpec | undefined)[] = [
    homePage(ctx, details, meta),
    installPage(ctx, details, meta),
    sitesPage(ctx, details, meta),
    permissionsPage(ctx, meta),
    screenshotsPage(ctx),
    ...docsPages(ctx, 50),
    changelog(ctx, meta),
    privacy(ctx, meta),
    termsPage(ctx, 91),
  ];
  return list.filter((page): page is PageSpec => page !== undefined);
}
