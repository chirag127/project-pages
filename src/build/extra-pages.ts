/**
 * Pages every project can get on top of its template's page set, built only
 * from real repo data. A page is skipped when there is nothing to put on it.
 *
 * - features, usage, configuration, faq, troubleshooting: matching "## "
 *   sections of the project's README. Relative links point back to GitHub.
 * - changelog: when the template page has no release notes, GitHub releases
 *   (with a token) or the project's Git tags are added to it.
 * - roadmap: open milestones and issues from GitHub (with a token).
 * - source: a file tree of the files Git tracks, and the clone command.
 * - support: the shared support page, when the template has none.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { supportPage } from '../templates/shared.ts';
import type { PageSpec, TemplateContext } from '../templates/types.ts';
import { gitTags, gitToplevel, headCommit, isRepoRoot, repoRelative, samePath, trackedFiles } from './git.ts';
import type { GitHubData, Release, Roadmap } from './github.ts';
import { escapeMd, mdLink } from './markdown.ts';
import { normalizeHeading, splitSections } from './readme.ts';

export interface HistoryEntry {
  name: string;
  /** YYYY-MM-DD */
  date?: string;
  url: string;
}

interface ReadmePage {
  slug: string;
  title: string;
  label?: string;
  order: number;
  description: (name: string) => string;
  headings: string[];
}

const README_PAGES: ReadmePage[] = [
  {
    slug: 'features',
    title: 'Features',
    order: 12,
    description: name => `What ${name} can do.`,
    headings: ['features', 'what it does', 'highlights', 'key features'],
  },
  {
    slug: 'usage',
    title: 'Usage',
    order: 25,
    description: name => `How to use ${name}.`,
    headings: ['usage', 'use', 'how to use', 'how it works', 'behavior', 'behaviour', 'getting started', 'quick start'],
  },
  {
    slug: 'configuration',
    title: 'Configuration',
    order: 35,
    description: name => `Settings and options of ${name}.`,
    headings: ['configuration', 'config', 'settings', 'options', 'environment variables'],
  },
  {
    slug: 'faq',
    title: 'Frequently asked questions',
    label: 'FAQ',
    order: 70,
    description: name => `Common questions about ${name}.`,
    headings: ['faq', 'frequently asked questions', 'questions'],
  },
  {
    slug: 'troubleshooting',
    title: 'Troubleshooting',
    order: 75,
    description: name => `Known limits of ${name} and what to do when something goes wrong.`,
    headings: [
      'troubleshooting',
      'known limitations',
      'limitations',
      'limits',
      'known issues',
      'compatibility',
      'risk',
      'risk note',
    ],
  },
];

const README_NAMES = ['README.md', 'readme.md', 'Readme.md'];
const TREE_DEPTH = 2;
const TREE_WIDTH = 15;

/** The GitHub repo that holds a file, and the file's path inside it. */
export function sourceLink(ctx: TemplateContext, file: string): { repo: string; path: string } | undefined {
  const rel = repoRelative(file);
  if (!rel) return undefined;
  const clean = (url: string) => url.replace(/\/+$/, '');
  if (isRepoRoot(ctx.projectRoot) && samePath(rel.top, ctx.projectRoot)) {
    return { repo: clean(ctx.project.repoUrl), path: rel.path };
  }
  if (ctx.site.repoUrl && samePath(rel.top, gitToplevel(ctx.repoRoot))) {
    return { repo: clean(ctx.site.repoUrl), path: rel.path };
  }
  return undefined;
}

/**
 * URL of a repo file on GitHub at the commit that is checked out, so the link
 * matches the content the page was built from (a submodule may be pinned).
 */
export function blobUrlFor(ctx: TemplateContext, file: string): string | undefined {
  const link = sourceLink(ctx, file);
  if (!link) return undefined;
  const ref = headCommit(dirname(file)) ?? 'HEAD';
  return `${link.repo}/blob/${ref}/${link.path.split('/').map(encodeURIComponent).join('/')}`;
}

/** "Edit page" URL on GitHub for a repo file. */
export function editUrlFor(ctx: TemplateContext, file: string): string | undefined {
  const link = sourceLink(ctx, file);
  if (!link || !/^https:\/\/github\.com\//i.test(link.repo)) return undefined;
  return `${link.repo}/edit/HEAD/${link.path.split('/').map(encodeURIComponent).join('/')}`;
}

/** Point relative README links and images at the file on GitHub. */
export function rewriteRelativeLinks(markdown: string, blobBase: string, rawBase: string): string {
  return markdown.replace(
    /(!?)\[([^\]]*)\]\(\s*([^)\s]+)([^)]*)\)/g,
    (all, bang: string, text: string, url: string, rest: string) => {
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(url)) return all;
      const clean = url.replace(/^\.\//, '').replace(/^\//, '');
      return `${bang}[${text}](${bang ? rawBase : blobBase}${clean}${rest})`;
    },
  );
}

function readmeFile(projectRoot: string): string | undefined {
  for (const name of README_NAMES) {
    const file = join(projectRoot, name);
    if (existsSync(file)) return file;
  }
  return undefined;
}

function readmePages(ctx: TemplateContext, have: Set<string>): PageSpec[] {
  const file = readmeFile(ctx.projectRoot);
  if (!file) return [];
  const link = sourceLink(ctx, file);
  const folder = link ? link.path.split('/').slice(0, -1).join('/') : '';
  const prefix = folder === '' ? '' : `${folder}/`;
  const repo = link?.repo ?? ctx.project.repoUrl.replace(/\/+$/, '');
  // Link to the checked-out commit: a pinned submodule may differ from the default branch.
  const ref = headCommit(dirname(file)) ?? 'HEAD';
  const blobBase = `${repo}/blob/${ref}/${prefix}`;
  const rawBase = `${repo}/raw/${ref}/${prefix}`;
  const { sections } = splitSections(readFileSync(file, 'utf8'));
  const readmeLink = mdLink('README', `${blobBase}${file.split(/[\\/]/).pop() ?? 'README.md'}`);
  const pages: PageSpec[] = [];
  for (const spec of README_PAGES) {
    if (have.has(spec.slug)) continue;
    const matched = sections.filter(
      section => spec.headings.includes(normalizeHeading(section.heading)) && section.body !== '',
    );
    if (matched.length === 0) continue;
    const parts = [`This page comes from the project ${readmeLink}.`];
    for (const section of matched) {
      if (matched.length > 1) parts.push(`## ${section.heading.trim()}`);
      parts.push(rewriteRelativeLinks(section.body, blobBase, rawBase));
    }
    pages.push({
      slug: spec.slug,
      title: spec.title,
      label: spec.label,
      description: spec.description(ctx.project.name),
      order: spec.order,
      body: `${parts.join('\n\n')}\n`,
      sourceFile: file,
    });
  }
  return pages;
}

function releasesMarkdown(releases: Release[]): string {
  return releases
    .map(release => {
      const title = release.name === release.tag ? release.tag : `${release.name} (${release.tag})`;
      const lines = [`## ${escapeMd(title)}`];
      const facts = [release.date ? `Released ${release.date}.` : '', release.prerelease ? 'Pre-release.' : '']
        .filter(Boolean)
        .join(' ');
      lines.push(`${facts} ${mdLink('Release page', release.url)}`.trim());
      if (release.body !== '') lines.push(release.body.replace(/^#{1,2}\s/gm, '### '));
      return lines.join('\n\n');
    })
    .join('\n\n');
}

function tagsMarkdown(ctx: TemplateContext, tags: { name: string; date: string }[]): string {
  const repo = ctx.project.repoUrl.replace(/\/+$/, '');
  const rows = tags.map(tag => `| ${mdLink(tag.name, `${repo}/tree/${encodeURIComponent(tag.name)}`)} | ${tag.date} |`);
  return ['## Tagged versions', '| Version | Date |', '| --- | --- |', ...rows].join('\n');
}

/** True when the template's changelog page has no release entries of its own. */
function isThinChangelog(page: PageSpec): boolean {
  return page.sourceFile === undefined && !/^##\s/m.test(page.body);
}

function roadmapPage(ctx: TemplateContext, roadmap: Roadmap): PageSpec | undefined {
  if (roadmap.milestones.length === 0 && roadmap.issues.length === 0) return undefined;
  const parts = [
    `Planned work for ${escapeMd(ctx.project.name)}, from the open milestones and issues on GitHub. Plans can change.`,
  ];
  if (roadmap.milestones.length > 0) {
    parts.push(
      '## Milestones',
      '| Milestone | Due | Open | Closed |',
      '| --- | --- | --- | --- |',
      ...roadmap.milestones.map(
        item => `| ${mdLink(item.title, item.url)} | ${item.due ?? ''} | ${item.open} | ${item.closed} |`,
      ),
    );
  }
  if (roadmap.issues.length > 0) {
    const lines = roadmap.issues.map(issue => {
      const extra = [...issue.labels, ...(issue.milestone ? [`milestone: ${issue.milestone}`] : [])];
      const tail = extra.length > 0 ? ` (${escapeMd(extra.join(', '))})` : '';
      return `- ${mdLink(`#${issue.number} ${issue.title}`, issue.url)}${tail}`;
    });
    parts.push('## Open issues', lines.join('\n'));
  }
  parts.push(`To suggest a change, ${mdLink('open an issue', `${ctx.project.repoUrl.replace(/\/+$/, '')}/issues`)}.`);
  return {
    slug: 'roadmap',
    title: 'Roadmap',
    description: `Planned work for ${ctx.project.name}.`,
    order: 85,
    body: `${parts.join('\n\n')}\n`,
  };
}

interface TreeNode {
  children: Map<string, TreeNode>;
}

function treeLines(node: TreeNode, depth: number): string[] {
  const entries = [...node.children.entries()].sort(([a, na], [b, nb]) => {
    const dirA = na.children.size > 0 ? 0 : 1;
    const dirB = nb.children.size > 0 ? 0 : 1;
    return dirA - dirB || a.localeCompare(b);
  });
  const lines: string[] = [];
  const pad = '  '.repeat(depth);
  for (const [name, child] of entries.slice(0, TREE_WIDTH)) {
    const isDir = child.children.size > 0;
    lines.push(`${pad}- ${escapeMd(name)}${isDir ? '/' : ''}`);
    if (isDir && depth + 1 < TREE_DEPTH) lines.push(...treeLines(child, depth + 1));
    else if (isDir) lines.push(`${pad}  - …`);
  }
  if (entries.length > TREE_WIDTH) lines.push(`${pad}- …`);
  return lines;
}

function sourcePage(ctx: TemplateContext): PageSpec | undefined {
  const files = trackedFiles(ctx.projectRoot);
  if (files.length === 0) return undefined;
  const root: TreeNode = { children: new Map() };
  for (const file of files) {
    let node = root;
    for (const part of file.split('/')) {
      let next = node.children.get(part);
      if (!next) {
        next = { children: new Map() };
        node.children.set(part, next);
      }
      node = next;
    }
  }
  const repo = ctx.project.repoUrl.replace(/\/+$/, '');
  const body = [
    "import { FileTree, LinkButton } from '@astrojs/starlight/components';",
    `${escapeMd(ctx.project.name)} is open source. These are the main files in ${mdLink('the repository', repo)} (${files.length} tracked files).`,
    ['<FileTree>', '', ...treeLines(root, 0), '', '</FileTree>'].join('\n'),
    '## Get the code',
    ['```sh title="Clone the repository"', `git clone ${repo}.git`, '```'].join('\n'),
    `<LinkButton href={${JSON.stringify(repo)}} icon="github" iconPlacement="start">Open on GitHub</LinkButton>`,
  ];
  return {
    slug: 'source',
    title: 'Source code',
    description: `Files in the ${ctx.project.name} repository and how to get them.`,
    order: 87,
    format: 'mdx',
    body: `${body.join('\n\n')}\n`,
  };
}

/** Release history from a changelog body: "## 1.2.0 (2026-12-01)" headings. */
export function historyFromChangelog(body: string, url: string): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  for (const match of body.matchAll(/^##[ \t]+(.+?)[ \t]*#*[ \t]*$/gm)) {
    const text = (match[1] ?? '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
    if (text === '') continue;
    const date = /(\d{4}-\d{2}-\d{2})/.exec(text)?.[1];
    const name =
      text
        .replace(/\(?\s*\d{4}-\d{2}-\d{2}\s*\)?/, '')
        .replace(/[\s:–-]+$/, '')
        .trim() || text;
    entries.push({ name, date, url });
  }
  return entries;
}

export interface ExtraInput {
  ctx: TemplateContext;
  pages: PageSpec[];
  /** True when other projects share this project's folder, so its README and files are not its own. */
  shared: boolean;
  github?: GitHubData;
  /** Site URL of the project's changelog page, base included. */
  changelogUrl: string;
}

export async function addExtraPages(input: ExtraInput): Promise<{ pages: PageSpec[]; history: HistoryEntry[] }> {
  const { ctx, shared, github } = input;
  const pages = [...input.pages];
  const have = new Set(pages.map(page => page.slug));
  const ownFolder = !shared && (!samePath(ctx.projectRoot, ctx.repoRoot) || isRepoRoot(ctx.projectRoot));
  if (ownFolder) pages.push(...readmePages(ctx, have));

  const releases = github ? await github.releases(ctx.project.repoUrl) : undefined;
  const tags = ownFolder && isRepoRoot(ctx.projectRoot) ? gitTags(ctx.projectRoot) : [];
  const changelog = pages.find(page => page.slug === 'changelog');
  if (changelog && isThinChangelog(changelog)) {
    if (releases && releases.length > 0)
      changelog.body = `${changelog.body.trimEnd()}\n\n${releasesMarkdown(releases)}\n`;
    else if (tags.length > 0) changelog.body = `${changelog.body.trimEnd()}\n\n${tagsMarkdown(ctx, tags)}\n`;
  }

  if (!have.has('roadmap') && github) {
    const roadmap = await github.roadmap(ctx.project.repoUrl);
    const page = roadmap ? roadmapPage(ctx, roadmap) : undefined;
    if (page) pages.push(page);
  }
  if (!have.has('source') && ownFolder) {
    const page = sourcePage(ctx);
    if (page) pages.push(page);
  }
  if (!have.has('support')) pages.push(supportPage(ctx));

  let history: HistoryEntry[];
  if (releases && releases.length > 0) {
    history = releases.map(release => ({ name: release.tag, date: release.date || undefined, url: release.url }));
  } else if (changelog && !isThinChangelog(changelog)) {
    history = historyFromChangelog(changelog.body, input.changelogUrl);
  } else {
    const repo = ctx.project.repoUrl.replace(/\/+$/, '');
    history = tags.map(tag => ({
      name: tag.name,
      date: tag.date,
      url: `${repo}/tree/${encodeURIComponent(tag.name)}`,
    }));
  }
  return { pages, history };
}
