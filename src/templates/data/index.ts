import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aside, escapeMd, mdLink, mdTable, splitFrontmatter } from '../../build/markdown.ts';
import { TYPE_LABELS } from '../../config/types.ts';
import { commonPages, pageUrl, projectLinks, readRepoFile, screenshotsMarkdown } from '../shared.ts';
import type { PageSpec, TemplateContext } from '../types.ts';

/**
 * Page set for filter lists and data repos (type 'data').
 *
 * Required pages (contract 2026-12-09): home, subscribe links, stats, changelog, license.
 * Pages: home (MDX), subscribe (MDX), stats (MDX), changelog, license, plus docs,
 * privacy and terms when the project has that data.
 *
 * project.details shape (all fields optional):
 *
 *   {
 *     "subscribeUrl": "https://...",          // shorthand for one adblock list named after the project
 *     "lists": [{
 *       "name": "Main list",                  // shown as a heading
 *       "url": "https://.../list.txt",        // https address people subscribe to
 *       "file": "lists/main.txt",             // repo-relative file; used to count rules for the stats page
 *       "format": "adblock",                  // "adblock" (default), "hosts" or "other"
 *       "description": "What it blocks."
 *     }],
 *     "stats": [{ "label": "Sites tested", "value": "120" }],  // extra numbers shown as written
 *     "licenseFile": "LICENSE"                // repo-relative; default: LICENSE, LICENSE.md or LICENSE.txt in the project folder
 *   }
 *
 * Counts on the stats page come from the list files at build time. Header fields
 * ("! Version:", "! Last modified:", "! Expires:") are shown as written in the file.
 */

export const LIST_FORMATS = ['adblock', 'hosts', 'other'] as const;
export type ListFormat = (typeof LIST_FORMATS)[number];

export interface DataList {
  name: string;
  url: string;
  file?: string;
  format: ListFormat;
  description?: string;
}

export interface DataStat {
  label: string;
  value: string;
}

export interface DataDetails {
  lists: DataList[];
  stats: DataStat[];
  licenseFile?: string;
}

export interface ListStats {
  /** Rules (adblock), domains (hosts) or non-empty lines (other). */
  count: number;
  /** Adblock only: network and cosmetic rule counts. */
  network?: number;
  cosmetic?: number;
  version?: string;
  lastModified?: string;
  expires?: string;
}

const FORMAT_LABELS: Record<ListFormat, string> = {
  adblock: 'Adblock filter list',
  hosts: 'Hosts file',
  other: 'Plain file',
};

const COUNT_UNITS: Record<ListFormat, string> = {
  adblock: 'rules',
  hosts: 'domains',
  other: 'lines',
};

const LICENSE_NAMES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'];

const COMPONENTS_IMPORT =
  "import { Aside, Card, CardGrid, LinkButton, LinkCard, Steps, Tabs, TabItem } from '@astrojs/starlight/components';";

/** A JSX attribute value that is safe for any text. */
function attr(value: string): string {
  return `{${JSON.stringify(value)}}`;
}

function fail(ctx: TemplateContext, message: string): never {
  throw new Error(`${ctx.project.slug}: details.${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(ctx: TemplateContext, value: unknown, where: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(ctx, `${where} must be a non-empty string`);
  return value;
}

function optionalText(ctx: TemplateContext, value: unknown, where: string): string | undefined {
  return value === undefined ? undefined : text(ctx, value, where);
}

function httpsUrl(ctx: TemplateContext, value: unknown, where: string): string {
  const url = text(ctx, value, where);
  if (!/^https:\/\/\S+$/.test(url)) fail(ctx, `${where} must be an https URL`);
  return url;
}

/** Read and check project.details for a data project. */
export function readDetails(ctx: TemplateContext): DataDetails {
  const details = ctx.project.details ?? {};
  const lists: DataList[] = [];

  if (details.lists !== undefined) {
    if (!Array.isArray(details.lists)) fail(ctx, 'lists must be an array');
    details.lists.forEach((item: unknown, index: number) => {
      const where = `lists[${index}]`;
      if (!isRecord(item)) fail(ctx, `${where} must be an object`);
      const format = item.format ?? 'adblock';
      if (!LIST_FORMATS.includes(format as ListFormat)) {
        fail(ctx, `${where}.format must be one of ${LIST_FORMATS.join(', ')}`);
      }
      lists.push({
        name: text(ctx, item.name, `${where}.name`),
        url: httpsUrl(ctx, item.url, `${where}.url`),
        file: optionalText(ctx, item.file, `${where}.file`),
        format: format as ListFormat,
        description: optionalText(ctx, item.description, `${where}.description`),
      });
    });
  }

  if (details.subscribeUrl !== undefined) {
    const url = httpsUrl(ctx, details.subscribeUrl, 'subscribeUrl');
    if (!lists.some(list => list.url === url)) {
      lists.unshift({ name: ctx.project.name, url, format: 'adblock' });
    }
  }

  const stats: DataStat[] = [];
  if (details.stats !== undefined) {
    if (!Array.isArray(details.stats)) fail(ctx, 'stats must be an array');
    details.stats.forEach((item: unknown, index: number) => {
      const where = `stats[${index}]`;
      if (!isRecord(item)) fail(ctx, `${where} must be an object`);
      const value = typeof item.value === 'number' ? String(item.value) : text(ctx, item.value, `${where}.value`);
      stats.push({ label: text(ctx, item.label, `${where}.label`), value });
    });
  }

  return { lists, stats, licenseFile: optionalText(ctx, details.licenseFile, 'licenseFile') };
}

function headerField(line: string, name: string): string | undefined {
  const match = new RegExp(`^!\\s*${name}\\s*:\\s*(.+)$`, 'i').exec(line);
  return match?.[1]?.trim();
}

/** Count rules, domains or lines in a list file. */
export function countRules(content: string, format: ListFormat): ListStats {
  const lines = content.split(/\r?\n/).map(line => line.trim());

  if (format === 'hosts') {
    let count = 0;
    for (const line of lines) {
      const entry = line.replace(/#.*$/, '').trim();
      if (entry === '') continue;
      const parts = entry.split(/\s+/);
      count += parts.length > 1 ? parts.length - 1 : 1;
    }
    return { count };
  }

  if (format === 'other') {
    return { count: lines.filter(line => line !== '').length };
  }

  const stats: ListStats = { count: 0, network: 0, cosmetic: 0 };
  for (const line of lines) {
    if (line === '') continue;
    if (line.startsWith('!')) {
      stats.version ??= headerField(line, 'Version');
      stats.lastModified ??= headerField(line, 'Last modified');
      stats.expires ??= headerField(line, 'Expires');
      continue;
    }
    if (/^\[.*\]$/.test(line) || line === '#' || /^#\s/.test(line)) continue;
    stats.count += 1;
    if (/#@?[?$%]?#/.test(line)) {
      stats.cosmetic = (stats.cosmetic ?? 0) + 1;
    } else {
      stats.network = (stats.network ?? 0) + 1;
    }
  }
  return stats;
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

/** A fenced code block whose fence is longer than any backtick run in the text. */
function fence(content: string, lang = 'text'): string {
  const longest = Math.max(2, ...(content.match(/`+/g) ?? []).map(run => run.length));
  const marks = '`'.repeat(longest + 1);
  return `${marks}${lang}\n${content.replace(/\s+$/, '')}\n${marks}`;
}

/** Adblock one-click subscribe link, understood by uBlock Origin, AdGuard and Adblock Plus. */
export function abpSubscribeHref(list: DataList): string {
  return `abp:subscribe?location=${encodeURIComponent(list.url)}&title=${encodeURIComponent(list.name)}`;
}

function latestRelease(ctx: TemplateContext): string | undefined {
  const file = ctx.project.changelogFile;
  if (!file) return undefined;
  const content = readRepoFile(ctx, file);
  if (content === undefined) return undefined;
  const match = /^##\s+(.+?)\s*#*\s*$/m.exec(splitFrontmatter(content).body);
  return match?.[1];
}

function homePage(ctx: TemplateContext, details: DataDetails): PageSpec {
  const { project } = ctx;
  const shots = screenshotsMarkdown(ctx);
  const listCount = details.lists.length;
  const cards = [
    `<LinkCard title="Subscribe" href=${attr(pageUrl(ctx, 'subscribe'))} description=${attr(
      listCount === 1 ? 'Add the list to your blocker.' : `Add any of the ${listCount} lists to your blocker.`,
    )} />`,
    `<LinkCard title="Stats" href=${attr(pageUrl(ctx, 'stats'))} description="Rule counts and list details." />`,
  ];
  if (project.changelogFile) {
    cards.push(
      `<LinkCard title="Changelog" href=${attr(pageUrl(ctx, 'changelog'))} description="What changed in each update." />`,
    );
  }
  cards.push(
    `<LinkCard title="License" href=${attr(pageUrl(ctx, 'license'))} description="How you may use and share the data." />`,
  );

  const parts = [
    COMPONENTS_IMPORT,
    escapeMd(project.summary),
    `Type: ${TYPE_LABELS[project.type]}.`,
    [
      `<LinkButton href=${attr(pageUrl(ctx, 'subscribe'))} icon="right-arrow">Subscribe</LinkButton>`,
      `<LinkButton href=${attr(project.repoUrl)} variant="secondary" icon="github">Source code</LinkButton>`,
    ].join('\n'),
  ];

  const latest = latestRelease(ctx);
  if (latest) {
    parts.push(
      `<Aside type="tip" title="Latest update">\n\n${escapeMd(latest)}. ${mdLink('Read the changelog', pageUrl(ctx, 'changelog'))}.\n\n</Aside>`,
    );
  }

  parts.push('## Pages', `<CardGrid>\n${cards.join('\n')}\n</CardGrid>`);
  if (shots.body !== '') parts.push('## Screenshots', shots.body);
  parts.push('## Links', projectLinks(ctx));

  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    order: 0,
    format: 'mdx',
    body: `${parts.join('\n\n')}\n`,
    assets: shots.assets,
  };
}

function steps(items: string[]): string {
  return `<Steps>\n\n${items.map((item, index) => `${index + 1}. ${item}`).join('\n')}\n\n</Steps>`;
}

function tabs(items: { label: string; body: string }[]): string {
  const inner = items.map(item => `<TabItem label=${attr(item.label)}>\n\n${item.body}\n\n</TabItem>`).join('\n');
  return `<Tabs>\n${inner}\n</Tabs>`;
}

function subscribeSection(list: DataList, multiple: boolean): string {
  const name = escapeMd(list.name);
  const parts: string[] = [];
  if (multiple) parts.push(`## ${name}`);
  if (list.description) parts.push(escapeMd(list.description));
  parts.push(`Format: ${FORMAT_LABELS[list.format]}. List address:`, fence(list.url));

  if (list.format === 'adblock') {
    parts.push(
      `<LinkButton href=${attr(abpSubscribeHref(list))} icon="add-document" iconPlacement="start">Subscribe with one click</LinkButton>`,
      'The button works when a blocker that understands subscribe links is installed. If nothing happens, add the address by hand.',
      tabs([
        {
          label: 'uBlock Origin',
          body: steps([
            'Open the uBlock Origin dashboard.',
            'Open the "Filter lists" tab.',
            'At the bottom, open "Import" and paste the list address.',
            'Select "Apply changes".',
          ]),
        },
        {
          label: 'AdGuard',
          body: steps([
            'Open the AdGuard settings and go to "Filters".',
            'Open "Custom" filters and choose to add a custom filter.',
            'Paste the list address and confirm.',
          ]),
        },
        {
          label: 'Adblock Plus',
          body: steps([
            'Open the Adblock Plus settings and go to "Advanced".',
            'In the filter lists section, choose to add a new filter list.',
            'Paste the list address and confirm.',
          ]),
        },
        {
          label: 'Other blockers',
          body: 'Most blockers that read Adblock syntax have a setting for custom or third-party filter lists. Paste the list address there.',
        },
      ]),
    );
  } else if (list.format === 'hosts') {
    parts.push(
      tabs([
        {
          label: 'Pi-hole',
          body: steps([
            'Open the Pi-hole web interface and go to the lists (adlists) page.',
            'Paste the list address and add it as a blocklist.',
            'Run "Update Gravity" from the Tools menu.',
          ]),
        },
        {
          label: 'AdGuard Home',
          body: steps([
            'Open AdGuard Home and go to "Filters", then "DNS blocklists".',
            'Choose to add a blocklist, then add a custom list.',
            'Enter a name, paste the list address and save.',
          ]),
        },
        {
          label: 'Hosts file',
          body: 'Download the file and add its lines to the hosts file of your system. You need admin rights for this. Download it again to get updates.',
        },
      ]),
    );
  } else {
    parts.push(
      `<LinkButton href=${attr(list.url)} icon="download" iconPlacement="start">Download ${name}</LinkButton>`,
    );
  }
  return parts.join('\n\n');
}

function subscribePage(ctx: TemplateContext, details: DataDetails): PageSpec {
  const { lists } = details;
  const parts = [COMPONENTS_IMPORT];
  if (lists.length === 0) {
    parts.push(
      `<Aside type="caution" title="Needs review">\n\nNo list address is set for this project yet. Check ${mdLink('the source repository', ctx.project.repoUrl)} for the files.\n\n</Aside>`,
    );
  } else {
    parts.push(
      lists.length === 1
        ? 'Add the list to your blocker once. It then updates on its own.'
        : `This project has ${lists.length} lists. Add the ones you want. Each one updates on its own.`,
      ...lists.map(list => subscribeSection(list, lists.length > 1)),
    );
  }
  return {
    slug: 'subscribe',
    title: 'Subscribe',
    description: `How to add ${ctx.project.name} to your blocker or DNS filter.`,
    order: 10,
    format: 'mdx',
    body: `${parts.join('\n\n')}\n`,
  };
}

function statsPage(ctx: TemplateContext, details: DataDetails): PageSpec {
  const measured = details.lists
    .filter((list): list is DataList & { file: string } => list.file !== undefined)
    .map(list => {
      const content = readRepoFile(ctx, list.file);
      if (content === undefined) throw new Error(`${ctx.project.slug}: list file not found: ${list.file}`);
      return { list, stats: countRules(content, list.format) };
    });

  const parts = [COMPONENTS_IMPORT];
  if (measured.length === 0 && details.stats.length === 0) {
    parts.push(
      `<Aside type="note" title="No stats yet">\n\nNo stats are published for this project yet. The list files are in ${mdLink('the source repository', ctx.project.repoUrl)}.\n\n</Aside>`,
    );
  } else {
    const cards = measured.map(({ list, stats }) => {
      const lines = [`**${formatNumber(stats.count)}** ${COUNT_UNITS[list.format]}`];
      if (list.format === 'adblock') {
        lines.push(
          `${formatNumber(stats.network ?? 0)} network rules and ${formatNumber(stats.cosmetic ?? 0)} cosmetic rules.`,
        );
      }
      return `<Card title=${attr(list.name)} icon="list-format">\n\n${lines.join('\n\n')}\n\n</Card>`;
    });
    for (const stat of details.stats) {
      cards.push(`<Card title=${attr(stat.label)} icon="analytics">\n\n**${escapeMd(stat.value)}**\n\n</Card>`);
    }
    parts.push(`<CardGrid>\n${cards.join('\n')}\n</CardGrid>`);

    if (measured.length > 0) {
      parts.push(
        '## List details',
        mdTable(
          ['List', 'Format', 'Count', 'Version', 'Last modified', 'Update interval'],
          measured.map(({ list, stats }) => [
            list.name,
            FORMAT_LABELS[list.format],
            `${formatNumber(stats.count)} ${COUNT_UNITS[list.format]}`,
            stats.version ?? 'Not given',
            stats.lastModified ?? 'Not given',
            stats.expires ?? 'Not given',
          ]),
        ),
        'Counts come from the list files in the source repository when this site was built. Version, last modified and update interval are copied from the list header.',
      );
    }
  }
  return {
    slug: 'stats',
    title: 'Stats',
    description: `Rule counts and list details for ${ctx.project.name}.`,
    order: 20,
    format: 'mdx',
    body: `${parts.join('\n\n')}\n`,
  };
}

function licenseText(ctx: TemplateContext, details: DataDetails): { file: string; content: string } | undefined {
  if (details.licenseFile) {
    const content = readRepoFile(ctx, details.licenseFile);
    if (content === undefined) throw new Error(`${ctx.project.slug}: licenseFile not found: ${details.licenseFile}`);
    return { file: details.licenseFile, content };
  }
  for (const name of LICENSE_NAMES) {
    const path = join(ctx.projectRoot, name);
    if (existsSync(path)) return { file: name, content: readFileSync(path, 'utf8') };
  }
  return undefined;
}

function licensePage(ctx: TemplateContext, details: DataDetails): PageSpec {
  const { project } = ctx;
  const found = licenseText(ctx, details);
  const parts: string[] = [];
  if (!project.license && !found) {
    parts.push(
      aside(
        'caution',
        'Needs review',
        `No license is set for this project in the site config, and no license file was found. Check ${mdLink('the source repository', project.repoUrl)} before you reuse the data.`,
      ),
    );
  } else {
    if (project.license) {
      parts.push(`${escapeMd(project.name)} is published under the ${escapeMd(project.license)} license.`);
    }
    parts.push(
      'You may use, copy and share the data under the terms of that license. Keep the license notice when you share copies.',
    );
    if (found) parts.push('## License text', fence(found.content));
  }
  parts.push(`The license file and its history are in ${mdLink('the source repository', project.repoUrl)}.`);
  return {
    slug: 'license',
    title: 'License',
    description: `License for ${project.name}.`,
    order: 85,
    body: `${parts.join('\n\n')}\n`,
  };
}

export function pages(ctx: TemplateContext): PageSpec[] {
  const details = readDetails(ctx);
  return [
    homePage(ctx, details),
    subscribePage(ctx, details),
    statsPage(ctx, details),
    licensePage(ctx, details),
    ...commonPages(ctx),
  ];
}
