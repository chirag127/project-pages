/**
 * Turns a validated site config into an Astro Starlight project in a work folder,
 * then builds it with Astro's JavaScript API.
 *
 * The Astro config is written as astro.config.mjs in the work folder, because
 * some Starlight plugins ship TypeScript source that only Vite can load.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroInlineConfig } from 'astro';
import { build } from 'astro';
import { PROJECT_TYPES, type ProjectType, type SiteConfig, TYPE_GROUP_LABELS, TYPE_LABELS } from '../config/types.ts';
import { fieldsNeedingReview } from '../legal/render.ts';
import { TEMPLATES } from '../templates/index.ts';
import { resolveInRepo } from '../templates/shared.ts';
import type { PageSpec, TemplateContext } from '../templates/types.ts';
import { normalizeBase, withBase } from './base.ts';
import { addExtraPages, editUrlFor, type HistoryEntry } from './extra-pages.ts';
import { isRepoRoot, lastCommitDate, samePath } from './git.ts';
import type { GitHubData } from './github.ts';
import { escapeMd, frontmatter, mdLink } from './markdown.ts';

export const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** Static Astro files copied into every work folder. */
export const APP_DIR = join(PACKAGE_ROOT, 'app');

const PAGE_SLUG = /^([a-z0-9]+(-[a-z0-9]+)*)(\/[a-z0-9]+(-[a-z0-9]+)*)*$/;
const NEWS_PREFIX = 'news';
const CHANGELOG_LIMIT = 300;
const INSTALL_SLUGS = ['install', 'download', 'launch', 'subscribe'];

export interface PreparedProject {
  slug: string;
  name: string;
  type: ProjectType;
  pages: { slug: string; title: string; href: string }[];
  needsReview: string[];
  /** Newest release, tag or changelog entry, newest first. */
  history: HistoryEntry[];
  /** YYYY-MM-DD of the last commit in the project's own folder. */
  updated?: string;
}

export interface PreparedSite {
  workDir: string;
  inlineConfig: AstroInlineConfig;
  projects: PreparedProject[];
  hasNews: boolean;
  /** The Starlight options written to astro.config.mjs, without plugins. */
  starlight: Record<string, unknown>;
  /** Names of the Starlight plugins the site uses. */
  plugins: string[];
}

export interface PrepareOptions {
  config: SiteConfig;
  /** Absolute path of the target repo. */
  repoRoot: string;
  /** Empty folder for the generated Astro project. */
  workDir: string;
  /** Absolute output folder for the built site. */
  outDir: string;
  /** Absolute path of site.config.json, for "Edit page" links and dates. */
  configFile?: string;
  /** GitHub API access for release notes and the roadmap. */
  github?: GitHubData;
  /** Fail the build on a broken internal link. */
  strictLinks?: boolean;
}

/** Path of a project page inside the site, without the base. Starlight adds the base to sidebar links. */
function pagePath(projectSlug: string, pageSlug: string): string {
  return pageSlug === '' ? `/${projectSlug}/` : `/${projectSlug}/${pageSlug}/`;
}

function checkPages(projectSlug: string, pages: PageSpec[]): void {
  if (pages.length === 0 || pages[0]?.slug !== '') {
    throw new Error(`${projectSlug}: the first page must be the project home page (slug "")`);
  }
  const seen = new Set<string>();
  for (const page of pages) {
    if (page.slug !== '' && !PAGE_SLUG.test(page.slug)) {
      throw new Error(`${projectSlug}: invalid page slug "${page.slug}"`);
    }
    if (seen.has(page.slug)) {
      throw new Error(`${projectSlug}: page slug "${page.slug}" is used twice`);
    }
    seen.add(page.slug);
    if (page.title.trim() === '') {
      throw new Error(`${projectSlug}: page "${page.slug}" has no title`);
    }
    for (const asset of page.assets ?? []) {
      if (!asset.to.startsWith(`${projectSlug}/`) || asset.to.split('/').includes('..')) {
        throw new Error(`${projectSlug}: asset target must start with "${projectSlug}/": ${asset.to}`);
      }
      if (!existsSync(asset.from)) {
        throw new Error(`${projectSlug}: asset not found: ${asset.from}`);
      }
    }
  }
}

function sortPages(pages: PageSpec[]): PageSpec[] {
  const [home, ...rest] = pages;
  const sorted = rest
    .map((page, index) => ({ page, index }))
    .sort((a, b) => (a.page.order ?? 50) - (b.page.order ?? 50) || a.index - b.index)
    .map(entry => entry.page);
  return home ? [home, ...sorted] : sorted;
}

interface PageMeta {
  editUrl?: string;
  lastUpdated?: string;
}

function writeDoc(file: string, data: Record<string, unknown>, body: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${frontmatter(data)}${body}`);
}

function metaFields(meta: PageMeta): Record<string, unknown> {
  const fields: Record<string, unknown> = { editUrl: meta.editUrl ?? false };
  if (meta.lastUpdated) fields.lastUpdated = new Date(`${meta.lastUpdated}T00:00:00Z`);
  return fields;
}

function writePage(docsDir: string, projectSlug: string, page: PageSpec, meta: PageMeta): void {
  const ext = page.format ?? 'md';
  const file =
    page.slug === '' ? join(docsDir, projectSlug, `index.${ext}`) : join(docsDir, projectSlug, `${page.slug}.${ext}`);
  const extra = page.frontmatter ?? {};
  const extraSidebar = typeof extra.sidebar === 'object' && extra.sidebar !== null ? extra.sidebar : {};
  writeDoc(
    file,
    {
      ...metaFields(meta),
      ...extra,
      title: page.title,
      description: page.description,
      sidebar: { ...extraSidebar, order: page.order, label: page.label },
    },
    page.body,
  );
}

function copyNews(repoRoot: string, newsDir: string, docsDir: string): number {
  const source = resolveInRepo(repoRoot, newsDir);
  if (!existsSync(source) || !statSync(source).isDirectory()) {
    throw new Error(`site.newsDir not found: ${newsDir}`);
  }
  const target = join(docsDir, NEWS_PREFIX);
  mkdirSync(target, { recursive: true });
  let count = 0;
  for (const entry of readdirSync(source).sort()) {
    const ext = extname(entry).toLowerCase();
    if (!['.md', '.mdx'].includes(ext) || entry.toLowerCase().startsWith('index.')) continue;
    cpSync(join(source, entry), join(target, entry));
    count += 1;
  }
  return count;
}

function contentConfig(hasNews: boolean): string {
  const lines = [
    "import { defineCollection } from 'astro:content';",
    "import { docsLoader } from '@astrojs/starlight/loaders';",
    "import { docsSchema } from '@astrojs/starlight/schema';",
  ];
  if (hasNews) lines.push("import { blogSchema } from 'starlight-blog/schema';");
  const schemaArgs = hasNews ? '{ extend: (context) => blogSchema(context) }' : '';
  lines.push(
    '',
    'export const collections = {',
    `  docs: defineCollection({ loader: docsLoader(), schema: docsSchema(${schemaArgs}) }),`,
    '};',
    '',
  );
  return lines.join('\n');
}

/** Text for props Starlight renders with set:html. */
function htmlText(text: string): string {
  return text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

/** A JSX string expression that MDX cannot read as markup. */
function jsx(text: string): string {
  return `{${JSON.stringify(text).replace(/[{}<>]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)}}`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

interface HomeInput {
  config: SiteConfig;
  base: string;
  hasNews: boolean;
  projects: PreparedProject[];
}

function homePage(input: HomeInput): { data: Record<string, unknown>; body: string } {
  const { config, base, hasNews, projects } = input;
  const actions: Record<string, unknown>[] = [
    { text: 'Browse all projects', link: withBase(base, '/projects/'), icon: 'right-arrow', variant: 'primary' },
    { text: 'What changed', link: withBase(base, '/changelog/'), icon: 'document', variant: 'secondary' },
  ];
  if (config.site.repoUrl) {
    actions.push({ text: 'Source code', link: config.site.repoUrl, icon: 'github', variant: 'minimal' });
  }
  const data = {
    title: config.site.title,
    description: config.site.description,
    template: 'splash',
    hero: { title: htmlText(config.site.title), tagline: htmlText(config.site.description), actions },
  };

  const typeCards = PROJECT_TYPES.filter(type => projects.some(project => project.type === type)).map(type => {
    const count = projects.filter(project => project.type === type).length;
    return `<Card title=${jsx(htmlText(TYPE_GROUP_LABELS[type]))} icon="puzzle">\n\n${plural(count, 'project', 'projects')}.\n\n</Card>`;
  });
  const total = projects.length;
  const pageCount = projects.reduce((sum, project) => sum + project.pages.length, 0);
  const releases = projects.reduce((sum, project) => sum + project.history.length, 0);
  const linkCards = [
    `<LinkCard title="All projects" href=${jsx(withBase(base, '/projects/'))} description=${jsx(htmlText(`A table of all ${plural(total, 'project', 'projects')}, grouped by type.`))} />`,
    `<LinkCard title="Compare projects" href=${jsx(withBase(base, '/compare/'))} description="Version, license, install link and policies side by side." />`,
    `<LinkCard title="Changelog" href=${jsx(withBase(base, '/changelog/'))} description=${jsx(htmlText(`${plural(releases, 'release', 'releases')} across every project, newest first.`))} />`,
  ];
  if (hasNews) {
    linkCards.push(
      `<LinkCard title="News" href=${jsx(withBase(base, `/${NEWS_PREFIX}/`))} description="Posts about the projects on this site." />`,
    );
  }
  const body = [
    "import { Card, CardGrid, LinkCard } from '@astrojs/starlight/components';",
    "import ProjectIndex from '../../components/ProjectIndex.astro';",
    '## At a glance',
    `${plural(total, 'project', 'projects')} with ${plural(pageCount, 'page', 'pages')} of guides, install steps and policies.`,
    `<CardGrid>\n${typeCards.join('\n')}\n</CardGrid>`,
    '## Browse',
    `<CardGrid>\n${linkCards.join('\n')}\n</CardGrid>`,
    '## Projects',
    '<ProjectIndex />',
    '',
  ].join('\n\n');
  return { data, body };
}

/** A Markdown table whose cells are already Markdown. Pipes in cells are escaped. */
function table(headers: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.map(cell => cell.replace(/(?<!\\)\|/g, '\\|')).join(' | ')} |`;
  return [line(headers), `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(line)].join('\n');
}

function projectsPage(projects: PreparedProject[], summaries: Map<string, string>, base: string): string {
  const parts = [
    `Every project on this site, grouped by type. ${plural(projects.length, 'project', 'projects')} in all. Use the search in the header to find a page.`,
  ];
  for (const type of PROJECT_TYPES) {
    const ofType = projects.filter(project => project.type === type);
    if (ofType.length === 0) continue;
    parts.push(
      `## ${TYPE_GROUP_LABELS[type]}`,
      table(
        ['Project', 'What it does', 'Latest version', 'Last change'],
        ofType.map(project => [
          mdLink(project.name, withBase(base, pagePath(project.slug, ''))),
          escapeMd(summaries.get(project.slug) ?? ''),
          project.history[0] ? escapeMd(project.history[0].name) : '',
          project.updated ?? project.history[0]?.date ?? '',
        ]),
      ),
    );
  }
  return `${parts.join('\n\n')}\n`;
}

function comparePage(config: SiteConfig, projects: PreparedProject[], base: string): string {
  const byslug = new Map(config.projects.map(project => [project.slug, project]));
  const rows = projects.map(project => {
    const source = byslug.get(project.slug);
    const slugs = new Set(project.pages.map(page => page.slug));
    const install = INSTALL_SLUGS.find(slug => slugs.has(slug));
    const pageLink = (slug: string, label: string) =>
      slugs.has(slug) ? mdLink(label, withBase(base, pagePath(project.slug, slug))) : '';
    return [
      mdLink(project.name, withBase(base, pagePath(project.slug, ''))),
      TYPE_LABELS[project.type],
      project.history[0] ? escapeMd(project.history[0].name) : '',
      escapeMd(source?.license ?? ''),
      project.updated ?? '',
      install ? pageLink(install, 'Install') : '',
      pageLink('privacy', 'Privacy'),
      pageLink('changelog', 'Changes'),
      String(project.pages.length),
    ];
  });
  return [
    'All projects side by side. An empty cell means the project has no data for it yet.',
    table(
      ['Project', 'Type', 'Latest version', 'License', 'Last change', 'Install', 'Privacy', 'Changelog', 'Pages'],
      rows,
    ),
    '',
  ].join('\n\n');
}

function changelogPage(projects: PreparedProject[], base: string, hasNews: boolean): string {
  const entries = projects
    .flatMap(project => project.history.map(entry => ({ project, entry })))
    .sort((a, b) => (b.entry.date ?? '').localeCompare(a.entry.date ?? ''));
  const parts: string[] = [];
  if (entries.length === 0) {
    parts.push('No project has published a release, tag or changelog entry yet.');
  } else {
    const shown = entries.slice(0, CHANGELOG_LIMIT);
    parts.push(
      `Releases and changelog entries from every project, newest first.${entries.length > shown.length ? ` The newest ${shown.length} of ${entries.length} are shown.` : ''}`,
      table(
        ['Date', 'Project', 'Version'],
        shown.map(({ project, entry }) => [
          entry.date ?? '',
          mdLink(project.name, withBase(base, pagePath(project.slug, ''))),
          mdLink(entry.name, entry.url),
        ]),
      ),
    );
  }
  if (hasNews) parts.push(`Posts about the projects are in ${mdLink('the news', withBase(base, `/${NEWS_PREFIX}/`))}.`);
  return `${parts.join('\n\n')}\n`;
}

function notFoundPage(base: string): string {
  return `This page does not exist. It may have moved. Go to ${mdLink('the list of all projects', withBase(base, '/projects/'))}, or use the search in the header.\n`;
}

function robotsTxt(url: string | undefined, base: string): string {
  const lines = ['User-agent: *', 'Allow: /'];
  if (url) lines.push('', `Sitemap: ${url.replace(/\/+$/, '')}${base}/sitemap-index.xml`);
  return `${lines.join('\n')}\n`;
}

function markdownContentOverride(hasNews: boolean): string {
  const inner = hasNews
    ? "import Inner from 'starlight-blog/overrides/MarkdownContent.astro';"
    : "import Inner from '@astrojs/starlight/components/MarkdownContent.astro';";
  return [
    '---',
    '/* Lets starlight-image-zoom and starlight-blog both extend Markdown content. */',
    "import ImageZoom from 'starlight-image-zoom/components/ImageZoom.astro';",
    inner,
    '---',
    '',
    '<ImageZoom />',
    '<Inner><slot /></Inner>',
    '',
  ].join('\n');
}

interface SidebarBadge {
  text: string;
  variant: 'note' | 'success' | 'default';
}
type SidebarItem =
  | { label: string; link: string; badge?: SidebarBadge }
  | { label: string; collapsed?: boolean; badge?: SidebarBadge; items: SidebarItem[] };

function sidebarFor(projects: PreparedProject[], hasNews: boolean): SidebarItem[] {
  const items: SidebarItem[] = [
    { label: 'Home', link: '/' },
    { label: 'All projects', link: '/projects/', badge: { text: String(projects.length), variant: 'default' } },
    { label: 'Compare projects', link: '/compare/' },
    { label: 'Changelog', link: '/changelog/' },
  ];
  if (hasNews) items.push({ label: 'News', link: `/${NEWS_PREFIX}/` });
  for (const type of PROJECT_TYPES) {
    const ofType = projects.filter(project => project.type === type);
    if (ofType.length === 0) continue;
    items.push({
      label: TYPE_GROUP_LABELS[type],
      collapsed: ofType.length > 3,
      badge: { text: String(ofType.length), variant: 'default' },
      items: ofType.map(project => {
        const version = project.history[0]?.name;
        return {
          label: project.name,
          collapsed: true,
          ...(version && version.length <= 16 ? { badge: { text: version, variant: 'note' as const } } : {}),
          items: project.pages.map(page => ({ label: page.title, link: page.href })),
        };
      }),
    });
  }
  return items;
}

function astroConfigFile(options: {
  site?: string;
  base: string;
  starlight: Record<string, unknown>;
  hasNews: boolean;
  strictLinks: boolean;
}): { text: string; plugins: string[] } {
  const imports = ["import starlight from '@astrojs/starlight';"];
  const plugins: string[] = [];
  imports.push("import starlightLinksValidator from 'starlight-links-validator';");
  plugins.push(
    `starlightLinksValidator(${JSON.stringify({
      errorOnRelativeLinks: false,
      failOnError: options.strictLinks,
      // The blog routes are added by starlight-blog, so the validator cannot see them.
      exclude: options.hasNews ? [`${options.base}/${NEWS_PREFIX}/`, `${options.base}/${NEWS_PREFIX}/**`] : [],
    })})`,
  );
  imports.push("import starlightImageZoom from 'starlight-image-zoom';");
  plugins.push('starlightImageZoom()');
  if (options.site) {
    imports.push("import starlightLlmsTxt from 'starlight-llms-txt';");
    plugins.push('starlightLlmsTxt()');
  }
  if (options.hasNews) {
    imports.push("import starlightBlog from 'starlight-blog';");
    plugins.push(
      `starlightBlog(${JSON.stringify({ prefix: NEWS_PREFIX, title: 'News', navigation: 'none', rss: options.site !== undefined })})`,
    );
  }
  const astro: Record<string, unknown> = {};
  if (options.site) astro.site = options.site;
  if (options.base) astro.base = options.base;
  const text = [
    '// Generated by project-pages. Do not edit.',
    ...imports,
    '',
    `const astro = ${JSON.stringify(astro, null, 2)};`,
    `const options = ${JSON.stringify(options.starlight, null, 2)};`,
    '',
    'export default {',
    '  ...astro,',
    `  integrations: [starlight({ ...options, plugins: [${plugins.join(', ')}] })],`,
    '};',
    '',
  ].join('\n');
  return { text, plugins: plugins.map(plugin => plugin.replace(/\(.*$/, '')) };
}

/** Write the Astro project for a site into workDir and return the Astro config. */
export async function prepareSite(options: PrepareOptions): Promise<PreparedSite> {
  const { config, repoRoot, workDir, outDir } = options;
  const base = normalizeBase(config.site.base);
  cpSync(APP_DIR, workDir, { recursive: true });
  const srcDir = join(workDir, 'src');
  const docsDir = join(srcDir, 'content', 'docs');
  const publicDir = join(workDir, 'public');
  mkdirSync(docsDir, { recursive: true });
  mkdirSync(publicDir, { recursive: true });
  mkdirSync(join(srcDir, 'data'), { recursive: true });
  mkdirSync(join(srcDir, 'components'), { recursive: true });

  const roots = config.projects.map(project => (project.path ? resolveInRepo(repoRoot, project.path) : repoRoot));
  const dates = new Map<string, string | undefined>();
  const dateOf = (file: string | undefined): string | undefined => {
    if (!file) return undefined;
    if (!dates.has(file)) dates.set(file, lastCommitDate(file));
    return dates.get(file);
  };

  const prepared: PreparedProject[] = [];
  const summaries = new Map<string, string>();
  for (const [index, project] of config.projects.entries()) {
    const projectRoot = roots[index] ?? repoRoot;
    const ctx: TemplateContext = { site: config.site, project, repoRoot, projectRoot };
    const shared = roots.filter(root => samePath(root, projectRoot)).length > 1;
    const templatePages = await TEMPLATES[project.type](ctx);
    const extra = await addExtraPages({
      ctx,
      pages: templatePages,
      shared,
      github: options.github,
      changelogUrl: withBase(base, pagePath(project.slug, 'changelog')),
    });
    const pages = sortPages(extra.pages);
    checkPages(project.slug, pages);
    const ownFolder = !shared && (!samePath(projectRoot, repoRoot) || isRepoRoot(projectRoot));
    for (const page of pages) {
      const source = page.sourceFile ?? options.configFile;
      writePage(docsDir, project.slug, page, {
        editUrl: source ? editUrlFor(ctx, resolve(source)) : undefined,
        lastUpdated: dateOf(source),
      });
      for (const asset of page.assets ?? []) {
        const target = join(publicDir, asset.to);
        mkdirSync(dirname(target), { recursive: true });
        cpSync(asset.from, target);
      }
    }
    summaries.set(project.slug, project.summary);
    prepared.push({
      slug: project.slug,
      name: project.name,
      type: project.type,
      pages: pages.map(page => ({
        slug: page.slug,
        title: page.label ?? page.title,
        href: pagePath(project.slug, page.slug),
      })),
      needsReview: project.legal ? fieldsNeedingReview(project.legal) : [],
      history: extra.history,
      updated: ownFolder ? dateOf(projectRoot) : undefined,
    });
  }

  const hasNews = config.site.newsDir !== undefined;
  if (config.site.newsDir !== undefined) copyNews(repoRoot, config.site.newsDir, docsDir);

  // Site pages belong to the site repo, not to the first project.
  const firstProject = config.projects[0] as SiteConfig['projects'][number];
  const siteProject = config.site.repoUrl ? { ...firstProject, repoUrl: config.site.repoUrl } : firstProject;
  const siteMeta = metaFields({
    editUrl: options.configFile
      ? editUrlFor(
          { site: config.site, project: siteProject, repoRoot, projectRoot: repoRoot },
          resolve(options.configFile),
        )
      : undefined,
    lastUpdated: dateOf(options.configFile),
  });

  const presentTypes = PROJECT_TYPES.filter(type => config.projects.some(project => project.type === type));
  const indexData = {
    projects: prepared.map(project => ({
      slug: project.slug,
      name: project.name,
      type: project.type,
      typeLabel: TYPE_LABELS[project.type],
      summary: summaries.get(project.slug) ?? '',
      href: withBase(base, pagePath(project.slug, '')),
      version: project.history[0]?.name,
      updated: project.updated ?? project.history[0]?.date,
    })),
    types: presentTypes.map(type => ({
      type,
      label: TYPE_LABELS[type],
      count: config.projects.filter(project => project.type === type).length,
    })),
  };
  writeFileSync(join(srcDir, 'data', 'projects.json'), `${JSON.stringify(indexData, null, 2)}\n`);

  const home = homePage({ config, base, hasNews, projects: prepared });
  writeDoc(join(docsDir, 'index.mdx'), { ...siteMeta, ...home.data }, home.body);
  writeDoc(
    join(docsDir, 'projects.md'),
    { ...siteMeta, title: 'All projects', description: `Every project on ${config.site.title}.` },
    projectsPage(prepared, summaries, base),
  );
  writeDoc(
    join(docsDir, 'compare.md'),
    { ...siteMeta, title: 'Compare projects', description: 'All projects side by side.', tableOfContents: false },
    comparePage(config, prepared, base),
  );
  writeDoc(
    join(docsDir, 'changelog.md'),
    { ...siteMeta, title: 'Changelog', description: 'Releases across every project, newest first.' },
    changelogPage(prepared, base, hasNews),
  );
  writeDoc(
    join(docsDir, '404.md'),
    {
      title: 'Page not found',
      description: 'This page does not exist.',
      template: 'splash',
      editUrl: false,
      pagefind: false,
      sidebar: { hidden: true },
    },
    notFoundPage(base),
  );
  writeFileSync(join(srcDir, 'content.config.ts'), contentConfig(hasNews));
  writeFileSync(join(srcDir, 'components', 'MarkdownContent.astro'), markdownContentOverride(hasNews));
  writeFileSync(join(publicDir, 'robots.txt'), robotsTxt(config.site.url, base));

  const social: Record<string, string>[] = [];
  if (config.site.repoUrl) social.push({ icon: 'github', label: 'Source code', href: config.site.repoUrl });
  if (hasNews && config.site.url) {
    social.push({
      icon: 'rss',
      label: 'News feed',
      href: `${config.site.url.replace(/\/+$/, '')}${base}/${NEWS_PREFIX}/rss.xml`,
    });
  }
  const starlight: Record<string, unknown> = {
    title: config.site.title,
    description: config.site.description,
    social,
    // Preserve Starlight's layout and theme switch while sharing the Oriz foundation.
    customCss: ['./src/styles/project-index.css'],
    components: {
      MarkdownContent: './src/components/MarkdownContent.astro',
      ThemeProvider: './src/components/OrizThemeBridge.astro',
    },
    // Dates come from each page's frontmatter (the last commit of its source file).
    lastUpdated: false,
    pagination: true,
    tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
    sidebar: sidebarFor(prepared, hasNews),
  };
  const astroConfig = astroConfigFile({
    site: config.site.url,
    base,
    starlight,
    hasNews,
    strictLinks: options.strictLinks ?? false,
  });
  writeFileSync(join(workDir, 'astro.config.mjs'), astroConfig.text);

  const inlineConfig: AstroInlineConfig = {
    root: workDir,
    configFile: 'astro.config.mjs',
    outDir,
    logLevel: 'warn',
  };

  return { workDir, inlineConfig, projects: prepared, hasNews, starlight, plugins: astroConfig.plugins };
}

/** Build the prepared site into its outDir. */
export async function buildPrepared(site: PreparedSite): Promise<void> {
  await build(site.inlineConfig);
}

/** Relative path for log lines. */
export function shortPath(path: string): string {
  const rel = relative(process.cwd(), path);
  return rel === '' ? '.' : rel;
}
