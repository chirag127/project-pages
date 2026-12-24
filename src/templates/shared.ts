/**
 * Helpers shared by every template. Templates in src/templates/<type>/ call these
 * and add their own type-specific pages.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse } from 'yaml';
import { withBase } from '../build/base.ts';
import { escapeMd, mdLink, splitFrontmatter, takeH1 } from '../build/markdown.ts';
import { TYPE_LABELS } from '../config/types.ts';
import { contactUrl, renderPrivacy, renderTerms } from '../legal/render.ts';
import type { PageAsset, PageSpec, TemplateContext } from './types.ts';

function assertInRepo(repoRoot: string, absolute: string, path: string): void {
  const rel = relative(repoRoot, absolute);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`Path leaves the repo: ${path}`);
  }
}

/** Resolve a repo-relative path and refuse lexical or linked paths outside the repo. */
export function resolveInRepo(repoRoot: string, path: string): string {
  const absolute = resolve(repoRoot, path);
  assertInRepo(repoRoot, absolute, path);
  // Missing files remain valid paths, but their existing parents must also be contained.
  let existing = absolute;
  while (!lstatSync(existing, { throwIfNoEntry: false })) existing = dirname(existing);
  assertInRepo(realpathSync(repoRoot), realpathSync(existing), path);
  return absolute;
}

/** Read a repo-relative text file. Returns undefined when it does not exist. */
export function readRepoFile(ctx: TemplateContext, path: string): string | undefined {
  const absolute = resolveInRepo(ctx.repoRoot, path);
  return existsSync(absolute) ? readFileSync(absolute, 'utf8') : undefined;
}

/** Site URL of a page in this project, for example /tab-tidy/install/. */
export function pageUrl(ctx: TemplateContext, slug: string): string {
  const path = slug === '' ? `/${ctx.project.slug}/` : `/${ctx.project.slug}/${slug}/`;
  return withBase(ctx.site.base, path);
}

/** Public URL of a copied asset, respecting site.base. */
export function assetUrl(ctx: TemplateContext, to: string): string {
  return withBase(ctx.site.base, `/${to.replace(/^\/+/, '')}`);
}

/** The repo's GitHub issues URL, or legal.contact when set. */
export function supportUrl(ctx: TemplateContext): string {
  return contactUrl(ctx.project);
}

/** Links to source, homepage and issues as a Markdown list. */
export function projectLinks(ctx: TemplateContext): string {
  const { project } = ctx;
  const links = [`- ${mdLink('Source code', project.repoUrl)}`];
  if (project.homepage) links.push(`- ${mdLink('Homepage', project.homepage)}`);
  links.push(`- ${mdLink('Report a problem or ask a question', supportUrl(ctx))}`);
  return links.join('\n');
}

/** Project home page. Templates may pass extra Markdown to add after the links. */
export function overviewPage(ctx: TemplateContext, extraBody = ''): PageSpec {
  const { project } = ctx;
  const body = [
    escapeMd(project.summary),
    `Type: ${TYPE_LABELS[project.type]}.`,
    '## Links',
    projectLinks(ctx),
    extraBody,
  ]
    .filter(part => part !== '')
    .join('\n\n');
  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    order: 0,
    body: `${body}\n`,
  };
}

/** Store links and install commands as Markdown. Empty string when there are none. */
export function installMarkdown(ctx: TemplateContext): string {
  const { project } = ctx;
  const parts: string[] = [];
  if (project.storeLinks && project.storeLinks.length > 0) {
    parts.push(project.storeLinks.map(link => `- ${mdLink(link.label, link.url)}`).join('\n'));
  }
  const install = project.install;
  if (install?.commands && install.commands.length > 0) {
    for (const item of install.commands) {
      if (item.label) parts.push(`${escapeMd(item.label)}:`);
      parts.push(`\`\`\`sh\n${item.command}\n\`\`\``);
    }
  }
  if (install?.url) parts.push(mdLink('Download', install.url));
  if (install?.notes) parts.push(escapeMd(install.notes));
  return parts.join('\n\n');
}

/**
 * Screenshots as Markdown images, plus the files to copy.
 * Repo-relative images are copied to public/<slug>/screenshots/.
 */
export function screenshotsMarkdown(ctx: TemplateContext): { body: string; assets: PageAsset[] } {
  const assets: PageAsset[] = [];
  const blocks = (ctx.project.screenshots ?? []).map((shot, index) => {
    let src = shot.src;
    if (!/^https:\/\//.test(shot.src)) {
      const from = resolveInRepo(ctx.repoRoot, shot.src);
      const name = `${index + 1}-${basename(from)}`;
      const to = `${ctx.project.slug}/screenshots/${name}`;
      assets.push({ from, to });
      src = assetUrl(ctx, to).split('/').map(encodeURIComponent).join('/');
    }
    const image = `![${escapeMd(shot.alt)}](${src})`;
    return shot.caption ? `${image}\n\n${escapeMd(shot.caption)}` : image;
  });
  return { body: blocks.join('\n\n'), assets };
}

/** Changelog page from project.changelogFile. Undefined when not set or missing. */
export function changelogPage(ctx: TemplateContext, order = 80): PageSpec | undefined {
  const file = ctx.project.changelogFile;
  if (!file) return undefined;
  const text = readRepoFile(ctx, file);
  if (text === undefined) {
    throw new Error(`${ctx.project.slug}: changelogFile not found: ${file}`);
  }
  const { body } = takeH1(splitFrontmatter(text).body);
  return {
    slug: 'changelog',
    title: 'Changelog',
    description: `Changes in each release of ${ctx.project.name}.`,
    order,
    body: body.trim() === '' ? 'No releases yet.\n' : body,
    sourceFile: resolveInRepo(ctx.repoRoot, file),
  };
}

function slugifySegment(segment: string): string {
  return segment
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function listMarkdownFiles(repoRoot: string, dir: string): string[] {
  const canonicalRoot = realpathSync(repoRoot);
  const ancestors = new Set<string>();
  const files: string[] = [];
  function walk(logicalDir: string, canonicalDir: string): void {
    assertInRepo(canonicalRoot, canonicalDir, logicalDir);
    if (ancestors.has(canonicalDir)) throw new Error(`Directory cycle: ${logicalDir}`);
    ancestors.add(canonicalDir);
    for (const entry of readdirSync(canonicalDir).sort()) {
      const full = join(logicalDir, entry);
      const canonical = realpathSync(join(canonicalDir, entry));
      assertInRepo(canonicalRoot, canonical, full);
      if (statSync(canonical).isDirectory()) {
        walk(full, canonical);
      } else if (['.md', '.mdx'].includes(extname(entry).toLowerCase())) {
        files.push(full);
      }
    }
    ancestors.delete(canonicalDir);
  }
  walk(dir, realpathSync(dir));
  return files;
}

/**
 * Pages from project.docsDir, placed under "docs/".
 * A file's own frontmatter is kept. Without a title, the first H1 or the file name is used.
 * Relative links and images inside these files are not rewritten.
 */
export function docsPages(ctx: TemplateContext, order = 50): PageSpec[] {
  const dir = ctx.project.docsDir;
  if (!dir) return [];
  const root = resolveInRepo(ctx.repoRoot, dir);
  if (!existsSync(root)) {
    throw new Error(`${ctx.project.slug}: docsDir not found: ${dir}`);
  }
  return listMarkdownFiles(ctx.repoRoot, root).map((file, index) => {
    const ext = extname(file).toLowerCase();
    const rel = relative(root, file).replace(/\\/g, '/').slice(0, -ext.length);
    const segments = rel.split('/').map(slugifySegment);
    if (segments[segments.length - 1] === 'index') segments.pop();
    const { data, body } = splitFrontmatter(readFileSync(resolveInRepo(ctx.repoRoot, file), 'utf8'));
    const meta = (data ? parse(data) : {}) as Record<string, unknown> | null;
    const fields = { ...(meta ?? {}) };
    const h1 = takeH1(body);
    let title = typeof fields.title === 'string' ? fields.title : undefined;
    let pageBody = body;
    if (!title && h1.title) {
      title = h1.title;
      pageBody = h1.body;
    }
    const description = typeof fields.description === 'string' ? fields.description : undefined;
    delete fields.title;
    delete fields.description;
    return {
      slug: ['docs', ...segments].join('/'),
      title: title ?? basename(file, ext).replace(/[-_]+/g, ' '),
      description,
      format: ext === '.mdx' ? 'mdx' : 'md',
      order: order + index,
      body: pageBody,
      frontmatter: fields,
      sourceFile: file,
    } satisfies PageSpec;
  });
}

/** Privacy policy page. Undefined when project.legal is not set. */
export function privacyPage(ctx: TemplateContext, order = 90): PageSpec | undefined {
  const legal = ctx.project.legal;
  if (!legal) return undefined;
  return {
    slug: 'privacy',
    title: 'Privacy policy',
    description: `What data ${ctx.project.name} collects, stores and sends.`,
    order,
    body: renderPrivacy(ctx.project, legal),
  };
}

/** Terms of use page. Undefined when project.legal is not set. */
export function termsPage(ctx: TemplateContext, order = 91): PageSpec | undefined {
  const legal = ctx.project.legal;
  if (!legal) return undefined;
  return {
    slug: 'terms',
    title: 'Terms of use',
    description: `Terms for using ${ctx.project.name}.`,
    order,
    body: renderTerms(ctx.project, legal, ctx.site.base),
  };
}

/** Support page: where to ask questions and report problems. */
export function supportPage(ctx: TemplateContext, order = 95): PageSpec {
  return {
    slug: 'support',
    title: 'Support',
    description: `How to get help with ${ctx.project.name}.`,
    order,
    body: [
      `To ask a question or report a problem, open an issue on ${mdLink('the project issue tracker', supportUrl(ctx))}.`,
      'Please include the version you use and the steps that show the problem.',
    ].join('\n\n'),
  };
}

/** Changelog, docs, privacy and terms, for whichever data the project has. */
export function commonPages(ctx: TemplateContext): PageSpec[] {
  const pages = [changelogPage(ctx), ...docsPages(ctx), privacyPage(ctx), termsPage(ctx)];
  return pages.filter((page): page is PageSpec => page !== undefined);
}
