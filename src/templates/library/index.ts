/**
 * Page set for libraries and npm packages (type 'library').
 *
 * Required pages (contract 2026-12-09): home, API, examples, changelog.
 * Pages, in sidebar order:
 * - "" (Overview): summary, link buttons, facts table, install tabs, quick-start
 *   steps, feature cards, screenshots, link cards to the other pages.
 * - "api": entry points read from package.json "exports" plus the reference in
 *   details.api (grouped entries with signature, parameters, returns, throws,
 *   example) or the Markdown file in details.apiFile.
 * - "examples": details.examples and the code files in details.examplesDir.
 * - "changelog": project.changelogFile, with the latest release in an aside.
 *   Without a changelog file the page says so and links to the source.
 * - docs/*, privacy and terms from the common config fields, when present.
 *
 * project.details shape: see ./details.ts. The template reads package.json from
 * the project folder (or details.manifest) for the package name, version,
 * license, engines, types and exports. It never invents facts: a row or section
 * without data is left out, and the API and examples pages say when nothing is
 * written yet.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import { aside, escapeMd, mdLink, splitFrontmatter, takeH1 } from '../../build/markdown.ts';
import {
  changelogPage,
  docsPages,
  pageUrl,
  privacyPage,
  projectLinks,
  readRepoFile,
  resolveInRepo,
  screenshotsMarkdown,
  termsPage,
} from '../shared.ts';
import type { PageSpec, TemplateContext } from '../types.ts';
import {
  type ApiEntry,
  type Example,
  entryPoints,
  importSpecifier,
  type LibraryDetails,
  type PackageManifest,
  parseDetails,
  readManifest,
} from './details.ts';
import {
  codeBlock,
  escapeHtml,
  importComponents,
  indentLines,
  inlineCode,
  jsxString,
  type LibraryIcon,
  latestRelease,
  linkButton,
  linkCard,
  rawRow,
} from './mdx.ts';

const ORDER = { home: 0, api: 20, examples: 30, docs: 50, changelog: 80, privacy: 90, terms: 91 } as const;

const EXAMPLE_LANGUAGES: Record<string, string> = {
  '.ts': 'ts',
  '.mts': 'ts',
  '.cts': 'ts',
  '.tsx': 'tsx',
  '.js': 'js',
  '.mjs': 'js',
  '.cjs': 'js',
  '.jsx': 'jsx',
  '.json': 'json',
  '.py': 'python',
  '.rs': 'rust',
  '.go': 'go',
  '.sh': 'sh',
  '.ps1': 'powershell',
  '.html': 'html',
  '.css': 'css',
  '.svelte': 'svelte',
  '.vue': 'vue',
  '.toml': 'toml',
  '.yaml': 'yaml',
  '.yml': 'yaml',
};

/** Everything the page builders need, computed once. */
interface Library {
  ctx: TemplateContext;
  details: LibraryDetails;
  manifest: PackageManifest | undefined;
  packageName: string | undefined;
  language: string;
  install: InstallVariant[];
  changelog: PageSpec | undefined;
  docs: PageSpec[];
}

interface InstallVariant {
  label: string;
  icon?: LibraryIcon;
  command: string;
}

/**
 * Plain config text as an MDX-safe paragraph. escapeMd covers Markdown and JSX
 * characters; a line that starts with "import" or "export" would be read as
 * ESM by MDX, so its first letter becomes a character reference.
 */
function text(value: string): string {
  return escapeMd(value).replace(
    /^([ \t]*)(import|export)\b/gm,
    (_, space: string, word: string) => `${space}&#${word.charCodeAt(0)};${word.slice(1)}`,
  );
}

function plainTitle(fileName: string): string {
  const words = fileName.replace(/[-_.]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const PACKAGE_MANAGER_ICONS: Record<string, LibraryIcon> = {
  npm: 'npm',
  npx: 'npm',
  pnpm: 'pnpm',
  yarn: 'seti:yarn',
  bun: 'bun',
  deno: 'deno',
  pip: 'seti:python',
  pipx: 'seti:python',
  uv: 'seti:python',
  cargo: 'seti:rust',
};

const NPM_INSTALL = /^npm (?:install|i|add)((?: (?:-D|--save-dev))?)((?: [@a-z0-9][\w.@/-]*)+)$/i;

/** pnpm, Yarn and Bun forms of a plain "npm install <packages>" command. Empty when it has other flags. */
function otherPackageManagers(npmCommand: string): InstallVariant[] {
  const match = NPM_INSTALL.exec(npmCommand.trim());
  if (!match) return [];
  const dev = (match[1] ?? '').trim() !== '';
  const names = (match[2] ?? '').trim();
  return [
    { label: 'pnpm', icon: 'pnpm', command: `pnpm add ${dev ? '--save-dev ' : ''}${names}` },
    { label: 'Yarn', icon: 'seti:yarn', command: `yarn add ${dev ? '--dev ' : ''}${names}` },
    { label: 'Bun', icon: 'bun', command: `bun add ${dev ? '--dev ' : ''}${names}` },
  ];
}

/** Install commands from config; a single npm command also gets pnpm, Yarn and Bun tabs. */
function installVariants(ctx: TemplateContext, packageName: string | undefined): InstallVariant[] {
  const commands = ctx.project.install?.commands ?? [];
  const variants: InstallVariant[] = commands.map((item, index) => {
    const tool = item.command.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    const icon = PACKAGE_MANAGER_ICONS[tool];
    return { label: item.label ?? (icon ? tool : `Command ${index + 1}`), icon, command: item.command };
  });
  const onNpm = (ctx.project.storeLinks ?? []).some(link => link.store.toLowerCase() === 'npm');
  if (variants.length === 0 && onNpm && packageName) {
    variants.push({ label: 'npm', icon: 'npm', command: `npm install ${packageName}` });
  }
  const only = variants[0];
  if (variants.length === 1 && only?.icon === 'npm') {
    if (only.label === 'npm' || /^with npm$/i.test(only.label)) only.label = 'npm';
    variants.push(...otherPackageManagers(only.command));
  }
  return variants;
}

function storeIcon(store: string): LibraryIcon {
  const id = store.toLowerCase();
  if (id === 'npm') return 'npm';
  if (id === 'github') return 'github';
  return 'external';
}

function hasTypes(manifest: PackageManifest): boolean {
  if (manifest.types) return true;
  return JSON.stringify(manifest.exports ?? null).includes('"types"');
}

function requirements(lib: Library): string[] {
  if (lib.details.requirements) return lib.details.requirements;
  const engines = lib.manifest?.engines ?? {};
  return Object.entries(engines).map(([name, range]) => `${name === 'node' ? 'Node.js' : name} ${range}`);
}

function installTabs(variants: InstallVariant[]): string {
  if (variants.length === 1 && variants[0]) return codeBlock(variants[0].command, 'sh');
  const items = variants.map(variant => {
    const icon = variant.icon ? ` icon="${variant.icon}"` : '';
    return [
      `<TabItem label=${jsxString(variant.label)}${icon}>`,
      '',
      codeBlock(variant.command, 'sh'),
      '',
      '</TabItem>',
    ].join('\n');
  });
  return ['<Tabs syncKey="package-manager">', ...items, '</Tabs>'].join('\n');
}

function factsTable(lib: Library): string {
  const { ctx, manifest } = lib;
  const rows: string[][] = [];
  if (lib.packageName) rows.push(['Package', inlineCode(lib.packageName, true)]);
  if (manifest?.version) rows.push(['Version in source', escapeMd(manifest.version)]);
  const latest = lib.changelog ? latestRelease(lib.changelog.body) : undefined;
  if (latest) rows.push(['Latest release', `${escapeMd(latest)} (${mdLink('changelog', pageUrl(ctx, 'changelog'))})`]);
  const license = ctx.project.license ?? manifest?.license;
  if (license) rows.push(['License', escapeMd(license)]);
  if (manifest && hasTypes(manifest)) rows.push(['TypeScript types', 'Included']);
  const needs = requirements(lib);
  if (needs.length > 0) rows.push(['Requires', needs.map(item => escapeMd(item)).join(', ')]);
  if (rows.length === 0) return '';
  return [rawRow(['Fact', 'Value']), rawRow(['---', '---']), ...rows.map(rawRow)].join('\n');
}

function homePage(lib: Library): PageSpec {
  const { ctx, details } = lib;
  const { project } = ctx;
  const components = new Set<string>(['LinkButton', 'LinkCard', 'CardGrid']);
  const parts: string[] = [text(project.summary)];

  const buttons = [linkButton(pageUrl(ctx, 'api'), 'Read the API', { icon: 'right-arrow' })];
  for (const link of project.storeLinks ?? []) {
    buttons.push(linkButton(link.url, link.label, { variant: 'secondary', icon: storeIcon(link.store) }));
  }
  buttons.push(linkButton(project.repoUrl, 'Source code', { variant: 'secondary', icon: 'github' }));
  parts.push(buttons.join('\n'));

  const facts = factsTable(lib);
  if (facts) parts.push('## At a glance', facts);

  const install = project.install;
  if (lib.install.length > 0 || install?.url || install?.notes) {
    parts.push('## Install');
    if (lib.install.length > 1) components.add('Tabs').add('TabItem');
    if (lib.install.length > 0) parts.push(installTabs(lib.install));
    if (install?.url) parts.push(linkButton(install.url, 'Download', { icon: 'download' }));
    if (install?.notes) parts.push(text(install.notes));
  }

  if (lib.install.length > 0 || details.quickStart) {
    components.add('Steps');
    const steps: string[] = [];
    if (lib.install.length > 0) steps.push('1. Install the package with one of the commands in Install.');
    if (details.quickStart) {
      steps.push(
        `${steps.length + 1}. Import it and call it:\n\n${indentLines(codeBlock(details.quickStart, lib.language), '   ')}`,
      );
    } else if (lib.packageName) {
      steps.push(`${steps.length + 1}. Import it from ${inlineCode(lib.packageName)} in your code.`);
    }
    steps.push(
      `${steps.length + 1}. Look up each export in ${mdLink('the API reference', pageUrl(ctx, 'api'))} and copy a pattern from ${mdLink('the examples', pageUrl(ctx, 'examples'))}.`,
    );
    parts.push('## Quick start', ['<Steps>', '', steps.join('\n\n'), '', '</Steps>'].join('\n'));
  }

  const features = details.features ?? [];
  if (features.length > 0) {
    parts.push('## Features');
    if (features.some(feature => feature.summary)) {
      components.add('Card');
      const cards = features.map(feature => {
        const open = `<Card title=${jsxString(escapeHtml(feature.title))} icon="approve-check">`;
        return feature.summary ? [open, '', text(feature.summary), '', '</Card>'].join('\n') : `${open}</Card>`;
      });
      parts.push(['<CardGrid>', ...cards, '</CardGrid>'].join('\n'));
    } else {
      parts.push(features.map(feature => `- ${text(feature.title)}`).join('\n'));
    }
  }

  const shots = screenshotsMarkdown(ctx);
  if (shots.body !== '') parts.push('## Screenshots', shots.body);

  const cards = [
    linkCard(pageUrl(ctx, 'api'), 'API reference', `Every export of ${lib.packageName ?? project.name}.`),
    linkCard(pageUrl(ctx, 'examples'), 'Examples', 'Short programs that show common tasks.'),
    linkCard(pageUrl(ctx, 'changelog'), 'Changelog', 'What changed in each release.'),
  ];
  for (const doc of lib.docs) {
    cards.push(linkCard(pageUrl(ctx, doc.slug), doc.title, doc.description));
  }
  parts.push('## Learn more', ['<CardGrid>', ...cards, '</CardGrid>'].join('\n'));
  parts.push('## Links', projectLinks(ctx));

  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    order: ORDER.home,
    format: 'mdx',
    body: `${importComponents(components)}\n\n${parts.join('\n\n')}\n`,
    assets: shots.assets,
  };
}

function entryPointsTable(lib: Library): string {
  if (!lib.manifest || !lib.packageName) return '';
  const points = entryPoints(lib.manifest);
  if (points.length === 0) return '';
  const name = lib.packageName;
  const rows = points.map(point =>
    rawRow([inlineCode(importSpecifier(name, point.subpath), true), inlineCode(point.target, true)]),
  );
  return [
    '## Entry points',
    'Read from the package.json of the source.',
    [rawRow(['Import from', 'File']), rawRow(['---', '---']), ...rows].join('\n'),
  ].join('\n\n');
}

function apiEntry(entry: ApiEntry, lib: Library, level: string): string {
  const parts: string[] = [`${level} ${text(entry.name)}`];
  const badges: string[] = [];
  if (entry.kind) badges.push(`<Badge text=${jsxString(entry.kind)} variant="note" />`);
  if (entry.since) badges.push(`<Badge text=${jsxString(`Since ${entry.since}`)} variant="default" />`);
  if (entry.deprecated) badges.push('<Badge text="Deprecated" variant="caution" />');
  if (badges.length > 0) parts.push(badges.join(' '));
  if (entry.signature) parts.push(codeBlock(entry.signature, lib.language));
  parts.push(text(entry.summary));
  if (entry.deprecated) {
    parts.push(['<Aside type="caution" title="Deprecated">', '', text(entry.deprecated), '', '</Aside>'].join('\n'));
  }
  if (entry.params && entry.params.length > 0) {
    const rows = entry.params.map(param =>
      rawRow([inlineCode(param.name, true), param.type ? inlineCode(param.type, true) : '', escapeMd(param.summary)]),
    );
    parts.push(
      'Parameters:',
      [rawRow(['Name', 'Type', 'Description']), rawRow(['---', '---', '---']), ...rows].join('\n'),
    );
  }
  if (entry.returns) parts.push(`Returns: ${text(entry.returns)}`);
  if (entry.throws) parts.push(`Throws: ${text(entry.throws)}`);
  if (entry.example) parts.push('Example:', codeBlock(entry.example, lib.language));
  return parts.join('\n\n');
}

function apiFromEntries(lib: Library, entries: ApiEntry[]): string {
  const groups = new Map<string, ApiEntry[]>();
  for (const entry of entries) {
    const key = entry.group ?? '';
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const grouped = [...groups.keys()].some(key => key !== '');
  const sections: string[] = [];
  for (const [group, list] of groups) {
    if (grouped) {
      sections.push(`## ${text(group === '' ? 'Other exports' : group)}`);
      sections.push(...list.map(entry => apiEntry(entry, lib, '###')));
    } else {
      sections.push('## Exports', ...list.map(entry => apiEntry(entry, lib, '###')));
    }
  }
  return sections.join('\n\n');
}

function apiPage(lib: Library): PageSpec {
  const { ctx, details } = lib;
  const name = lib.packageName ?? ctx.project.name;
  const base = {
    slug: 'api',
    title: 'API reference',
    description: `Every public export of ${name}, with signatures and examples.`,
    label: 'API',
    order: ORDER.api,
  };

  if (details.apiFile) {
    const raw = readRepoFile(ctx, details.apiFile);
    if (raw === undefined) throw new Error(`${ctx.project.slug}: details.apiFile not found: ${details.apiFile}`);
    const body = takeH1(splitFrontmatter(raw).body).body.trim();
    // Plain Markdown page: the file is author text and may hold characters MDX rejects.
    const lead = `The reference below comes from ${inlineCode(details.apiFile)} in the source.`;
    const parts = [lead, body === '' ? aside('note', 'Not written yet', 'The API file is empty.') : body];
    return { ...base, format: 'md', body: `${parts.join('\n\n')}\n` };
  }

  const components = new Set<string>(['Aside']);
  const parts: string[] = [];
  if (lib.packageName) parts.push(`Import everything below from ${inlineCode(lib.packageName)}.`);
  const entries = entryPointsTable(lib);
  if (entries) parts.push(entries);
  if (details.api && details.api.length > 0) {
    if (details.api.some(entry => entry.kind || entry.since || entry.deprecated)) components.add('Badge');
    parts.push(apiFromEntries(lib, details.api));
  } else {
    parts.push(
      [
        '<Aside type="note" title="Reference not written yet">',
        '',
        `This page has no API entries yet. Until it does, read the exported types in ${mdLink('the source code', ctx.project.repoUrl)}.`,
        '',
        '</Aside>',
      ].join('\n'),
    );
  }
  return { ...base, format: 'mdx', body: `${importComponents(components)}\n\n${parts.join('\n\n')}\n` };
}

function listCodeFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir).sort()) {
    if (entry.startsWith('.')) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...listCodeFiles(full));
    else if (!['.md', '.mdx'].includes(extname(entry).toLowerCase())) files.push(full);
  }
  return files;
}

function fenceTitle(file: string): string {
  const name = basename(file);
  return /^[\w.-]+$/.test(name) ? ` title="${name}"` : '';
}

function exampleSection(lib: Library, example: Example): string {
  let code = example.code ?? '';
  let lang = example.lang ?? lib.language;
  let title = '';
  if (example.file) {
    const content = readRepoFile(lib.ctx, example.file);
    if (content === undefined) throw new Error(`${lib.ctx.project.slug}: example file not found: ${example.file}`);
    code = content;
    lang = example.lang ?? EXAMPLE_LANGUAGES[extname(example.file).toLowerCase()] ?? 'text';
    title = fenceTitle(example.file);
  }
  const parts = [`## ${text(example.title)}`];
  if (example.summary) parts.push(text(example.summary));
  parts.push(codeBlock(code, `${lang}${title}`));
  return parts.join('\n\n');
}

function examplesFromDir(lib: Library): Example[] {
  const dir = lib.details.examplesDir;
  if (!dir) return [];
  const root = resolveInRepo(lib.ctx.repoRoot, dir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`${lib.ctx.project.slug}: details.examplesDir not found: ${dir}`);
  }
  return listCodeFiles(root).map(file => {
    const rel = relative(lib.ctx.repoRoot, file).replace(/\\/g, '/');
    const ext = extname(file);
    return { title: plainTitle(basename(file, ext)), file: rel };
  });
}

function examplesPage(lib: Library): PageSpec {
  const { ctx, details } = lib;
  const examples = [...(details.examples ?? []), ...examplesFromDir(lib)];
  const components = new Set<string>();
  const parts: string[] = [];
  if (examples.length > 0) {
    parts.push(
      `Each example is a complete snippet. Install the package first (see ${mdLink('the overview', pageUrl(ctx, ''))}).`,
    );
    parts.push(...examples.map(example => exampleSection(lib, example)));
  } else if (details.quickStart) {
    parts.push('## Quick start', codeBlock(details.quickStart, lib.language));
  } else {
    components.add('Aside');
    parts.push(
      [
        '<Aside type="note" title="No examples yet">',
        '',
        `This project has no examples on this site yet. See the tests and README in ${mdLink('the source code', ctx.project.repoUrl)}.`,
        '',
        '</Aside>',
      ].join('\n'),
    );
  }
  const head = components.size > 0 ? `${importComponents(components)}\n\n` : '';
  return {
    slug: 'examples',
    title: 'Examples',
    description: `Short programs that use ${lib.packageName ?? ctx.project.name}.`,
    order: ORDER.examples,
    format: 'mdx',
    body: `${head}${parts.join('\n\n')}\n`,
  };
}

function libraryChangelog(lib: Library): PageSpec {
  const { ctx } = lib;
  if (lib.changelog) {
    const latest = latestRelease(lib.changelog.body);
    const lead = latest ? `${aside('tip', 'Latest release', escapeMd(latest))}\n\n` : '';
    return { ...lib.changelog, order: ORDER.changelog, body: `${lead}${lib.changelog.body}` };
  }
  const host = /^https:\/\/github\.com\//i.test(ctx.project.repoUrl);
  const where = host
    ? mdLink('the releases on GitHub', `${ctx.project.repoUrl.replace(/\/+$/, '')}/releases`)
    : mdLink('the source code', ctx.project.repoUrl);
  return {
    slug: 'changelog',
    title: 'Changelog',
    description: `Changes in each release of ${ctx.project.name}.`,
    order: ORDER.changelog,
    body: `${aside('note', 'No changelog file yet', `This project does not publish a changelog file yet. See ${where}.`)}\n`,
  };
}

export function pages(ctx: TemplateContext): PageSpec[] {
  const details = parseDetails(ctx.project.slug, ctx.project.details);
  const manifest = readManifest(ctx, details);
  const packageName = details.packageName ?? manifest?.name;
  const lib: Library = {
    ctx,
    details,
    manifest,
    packageName,
    language: details.language ?? 'ts',
    install: installVariants(ctx, packageName),
    changelog: changelogPage(ctx, ORDER.changelog),
    docs: docsPages(ctx, ORDER.docs),
  };
  const result: PageSpec[] = [homePage(lib), apiPage(lib), examplesPage(lib), ...lib.docs, libraryChangelog(lib)];
  for (const page of [privacyPage(ctx, ORDER.privacy), termsPage(ctx, ORDER.terms)]) {
    if (page) result.push(page);
  }
  return result;
}
