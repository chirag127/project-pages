/**
 * Turns a validated site config into an Astro Starlight project in a work folder,
 * then builds it with Astro's JavaScript API.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import starlight from '@astrojs/starlight';
import type { AstroInlineConfig } from 'astro';
import { build } from 'astro';
import starlightBlog from 'starlight-blog';
import { PROJECT_TYPES, type ProjectType, type SiteConfig, TYPE_GROUP_LABELS, TYPE_LABELS } from '../config/types.ts';
import { fieldsNeedingReview } from '../legal/render.ts';
import { TEMPLATES } from '../templates/index.ts';
import { resolveInRepo } from '../templates/shared.ts';
import type { PageSpec, TemplateContext } from '../templates/types.ts';
import { escapeMd, frontmatter } from './markdown.ts';

export const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** Static Astro files copied into every work folder. */
export const APP_DIR = join(PACKAGE_ROOT, 'app');

const PAGE_SLUG = /^([a-z0-9]+(-[a-z0-9]+)*)(\/[a-z0-9]+(-[a-z0-9]+)*)*$/;
const NEWS_PREFIX = 'news';

export interface PreparedProject {
  slug: string;
  name: string;
  type: ProjectType;
  pages: { slug: string; title: string; href: string }[];
  needsReview: string[];
}

export interface PreparedSite {
  workDir: string;
  inlineConfig: AstroInlineConfig;
  projects: PreparedProject[];
  hasNews: boolean;
}

export interface PrepareOptions {
  config: SiteConfig;
  /** Absolute path of the target repo. */
  repoRoot: string;
  /** Empty folder for the generated Astro project. */
  workDir: string;
  /** Absolute output folder for the built site. */
  outDir: string;
}

function pageHref(projectSlug: string, pageSlug: string): string {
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

function writePage(docsDir: string, projectSlug: string, page: PageSpec): void {
  const ext = page.format ?? 'md';
  const file =
    page.slug === '' ? join(docsDir, projectSlug, `index.${ext}`) : join(docsDir, projectSlug, `${page.slug}.${ext}`);
  const extra = page.frontmatter ?? {};
  const extraSidebar = typeof extra.sidebar === 'object' && extra.sidebar !== null ? extra.sidebar : {};
  const data = {
    ...extra,
    title: page.title,
    description: page.description,
    sidebar: { ...extraSidebar, order: page.order, label: page.label },
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${frontmatter(data)}${page.body}`);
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

function homePage(config: SiteConfig): string {
  const data = {
    title: config.site.title,
    description: config.site.description,
    tableOfContents: false,
    sidebar: { hidden: true },
  };
  return [
    frontmatter(data),
    "import ProjectIndex from '../../components/ProjectIndex.astro';",
    '',
    escapeMd(config.site.description),
    '',
    '<ProjectIndex />',
    '',
  ].join('\n');
}

function robotsTxt(url: string | undefined): string {
  const lines = ['User-agent: *', 'Allow: /'];
  if (url) lines.push('', `Sitemap: ${url.replace(/\/+$/, '')}/sitemap-index.xml`);
  return `${lines.join('\n')}\n`;
}

type SidebarItem = { label: string; link: string } | { label: string; collapsed?: boolean; items: SidebarItem[] };

function sidebarFor(projects: PreparedProject[], hasNews: boolean): SidebarItem[] {
  const items: SidebarItem[] = [{ label: 'All projects', link: '/' }];
  if (hasNews) items.push({ label: 'News', link: `/${NEWS_PREFIX}/` });
  for (const type of PROJECT_TYPES) {
    const ofType = projects.filter(project => project.type === type);
    if (ofType.length === 0) continue;
    items.push({
      label: TYPE_GROUP_LABELS[type],
      items: ofType.map(project => ({
        label: project.name,
        collapsed: true,
        items: project.pages.map(page => ({ label: page.title, link: page.href })),
      })),
    });
  }
  return items;
}

/** Write the Astro project for a site into workDir and return the Astro config. */
export async function prepareSite(options: PrepareOptions): Promise<PreparedSite> {
  const { config, repoRoot, workDir, outDir } = options;
  cpSync(APP_DIR, workDir, { recursive: true });
  const srcDir = join(workDir, 'src');
  const docsDir = join(srcDir, 'content', 'docs');
  const publicDir = join(workDir, 'public');
  mkdirSync(docsDir, { recursive: true });
  mkdirSync(publicDir, { recursive: true });
  mkdirSync(join(srcDir, 'data'), { recursive: true });

  const prepared: PreparedProject[] = [];
  for (const project of config.projects) {
    const projectRoot = project.path ? resolveInRepo(repoRoot, project.path) : repoRoot;
    const ctx: TemplateContext = { site: config.site, project, repoRoot, projectRoot };
    const pages = sortPages(await TEMPLATES[project.type](ctx));
    checkPages(project.slug, pages);
    for (const page of pages) {
      writePage(docsDir, project.slug, page);
      for (const asset of page.assets ?? []) {
        const target = join(publicDir, asset.to);
        mkdirSync(dirname(target), { recursive: true });
        cpSync(asset.from, target);
      }
    }
    prepared.push({
      slug: project.slug,
      name: project.name,
      type: project.type,
      pages: pages.map(page => ({
        slug: page.slug,
        title: page.label ?? page.title,
        href: pageHref(project.slug, page.slug),
      })),
      needsReview: project.legal ? fieldsNeedingReview(project.legal) : [],
    });
  }

  const hasNews = config.site.newsDir !== undefined;
  if (config.site.newsDir !== undefined) copyNews(repoRoot, config.site.newsDir, docsDir);

  const presentTypes = PROJECT_TYPES.filter(type => config.projects.some(project => project.type === type));
  const indexData = {
    projects: config.projects.map(project => ({
      slug: project.slug,
      name: project.name,
      type: project.type,
      typeLabel: TYPE_LABELS[project.type],
      summary: project.summary,
      href: pageHref(project.slug, ''),
    })),
    types: presentTypes.map(type => ({
      type,
      label: TYPE_LABELS[type],
      count: config.projects.filter(project => project.type === type).length,
    })),
  };
  writeFileSync(join(srcDir, 'data', 'projects.json'), `${JSON.stringify(indexData, null, 2)}\n`);
  writeFileSync(join(docsDir, 'index.mdx'), homePage(config));
  writeFileSync(join(srcDir, 'content.config.ts'), contentConfig(hasNews));
  writeFileSync(join(publicDir, 'robots.txt'), robotsTxt(config.site.url));

  const inlineConfig: AstroInlineConfig = {
    root: workDir,
    configFile: false,
    outDir,
    site: config.site.url,
    logLevel: 'warn',
    integrations: [
      starlight({
        title: config.site.title,
        description: config.site.description,
        ...(config.site.repoUrl
          ? { social: [{ icon: 'github', label: 'Source code', href: config.site.repoUrl }] }
          : {}),
        customCss: [
          '@fontsource/atkinson-hyperlegible-next/400.css',
          '@fontsource/atkinson-hyperlegible-next/700.css',
          '@fontsource/atkinson-hyperlegible-mono/400.css',
          '@fontsource/atkinson-hyperlegible-mono/700.css',
          './src/styles/clear-paper.css',
          './src/styles/project-index.css',
        ],
        components: {
          ThemeProvider: './src/components/overrides/ThemeProvider.astro',
          ThemeSelect: './src/components/overrides/ThemeSelect.astro',
        },
        expressiveCode: { themes: ['github-light'], useStarlightDarkModeSwitch: false },
        sidebar: sidebarFor(prepared, hasNews),
        plugins: hasNews
          ? [
              starlightBlog({
                prefix: NEWS_PREFIX,
                title: 'News',
                navigation: 'none',
                rss: config.site.url !== undefined,
              }),
            ]
          : [],
      }),
    ],
  };

  return { workDir, inlineConfig, projects: prepared, hasNews };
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
