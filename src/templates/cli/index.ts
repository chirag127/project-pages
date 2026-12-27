/**
 * Page set for CLI tools (type 'cli').
 *
 * Required pages (contract 2026-12-09): home, install, commands reference, docs, changelog.
 * Privacy and terms are added when project.legal is set.
 *
 * Pages and slugs:
 *   ""           Home: summary, latest release, buttons, feature cards, quick start steps,
 *                screenshots, docs cards and links (MDX).
 *   "install"    Requirements, install commands in tabs, download button, store links,
 *                and a check step (MDX).
 *   "commands"   Commands reference: global options, then each command with usage,
 *                options and examples (Markdown).
 *   "docs"       Landing page with a card per page from project.docsDir. Without docs, it
 *                points to the README. Skipped when docsDir has its own index page.
 *   "docs/..."   Pages from project.docsDir.
 *   "changelog"  Rendered from project.changelogFile. Without one, it points to GitHub Releases.
 *   "privacy", "terms"  From project.legal.
 *
 * project.details shape (every field is optional; unknown fields are rejected):
 *   {
 *     "bin": "repo-sweep",                       // default: first package.json "bin" entry
 *     "checkCommand": "repo-sweep --version",    // shown as the last install step
 *     "features": ["Text", { "title": "T", "description": "D" }],
 *     "requirements": ["Git 2.40 or later"],     // default: "Node.js <engines.node>"
 *     "globalOptions": [{ "flag": "--json", "description": "Print JSON." }],
 *     "commands": [{
 *       "name": "scan",
 *       "summary": "Scan a repo and print a report.",
 *       "usage": "repo-sweep scan [path]",       // default: "<bin> <name>"
 *       "options": [{ "flag": "--days <n>", "description": "Age limit." }],
 *       "examples": [{ "command": "repo-sweep scan .", "description": "Scan this repo." }]
 *     }]
 *   }
 * The template reads <projectRoot>/package.json for "bin" and "engines.node" when it exists.
 */
import { aside, escapeMd, mdLink, mdTable } from '../../build/markdown.ts';
import type { ProjectConfig } from '../../config/types.ts';
import { TYPE_LABELS } from '../../config/types.ts';
import {
  changelogPage,
  docsPages,
  pageUrl,
  privacyPage,
  projectLinks,
  readRepoFile,
  screenshotsMarkdown,
  termsPage,
} from '../shared.ts';
import type { PageSpec, TemplateContext } from '../types.ts';
import { type CliDetails, type CliOption, readCliDetails, usageOf } from './details.ts';
import {
  type CliIcon,
  codeBlock,
  escapeHtml,
  importComponents,
  inlineCode,
  jsxString,
  latestRelease,
  linkButton,
  rawRow,
} from './mdx.ts';

const ORDER = { home: 0, install: 10, commands: 20, docsLanding: 49, docs: 50, changelog: 80 } as const;

function repoBase(ctx: TemplateContext): string {
  return ctx.project.repoUrl.replace(/\/+$/, '');
}

/** Icon for an install command, picked from its first word. */
function installIcon(command: string): CliIcon {
  const tool = command.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  const icons: Record<string, CliIcon> = {
    npm: 'npm',
    npx: 'npm',
    pnpm: 'pnpm',
    bun: 'bun',
    bunx: 'bun',
    deno: 'deno',
    brew: 'homebrew',
    nix: 'nix',
  };
  return icons[tool] ?? 'setting';
}

/** Tab label for an install command: its label, else the tool name. */
function installLabel(label: string | undefined, command: string, index: number): string {
  if (label) return label;
  const tool = command.trim().split(/\s+/)[0];
  return tool ? tool : `Option ${index + 1}`;
}

function optionsTable(options: CliOption[]): string {
  return [
    rawRow(['Option', 'What it does']),
    rawRow(['---', '---']),
    ...options.map(option => rawRow([inlineCode(option.flag), escapeMd(option.description)])),
  ].join('\n');
}

/** The first command a new user can run, for the quick start. */
function firstRun(details: CliDetails): { command: string; description?: string } | undefined {
  for (const entry of details.commands) {
    const example = entry.examples[0];
    if (example) return example;
  }
  const first = details.commands[0];
  const usage = first ? usageOf(first, details.bin) : undefined;
  return usage && first ? { command: usage, description: first.summary } : undefined;
}

function featureCards(details: CliDetails): string {
  const cards =
    details.features.length > 0
      ? details.features.map(feature => ({ title: feature.title, body: feature.description ?? '' }))
      : details.commands.map(entry => ({ title: usageOf(entry, details.bin) ?? entry.name, body: entry.summary }));
  if (cards.length === 0) return '';
  const icons: CliIcon[] = ['rocket', 'star', 'puzzle', 'analytics', 'list-format', 'approve-check'];
  const items = cards.map((card, index) => {
    const icon = icons[index % icons.length] ?? 'star';
    const body = card.body === '' ? '' : `\n\n${escapeMd(card.body)}\n\n`;
    return `<Card title=${jsxString(escapeHtml(card.title))} icon="${icon}">${body}</Card>`;
  });
  const heading = details.features.length > 0 ? '## Features' : '## What it does';
  return [heading, '<CardGrid>', ...items, '</CardGrid>'].join('\n\n');
}

function quickStart(ctx: TemplateContext, details: CliDetails): string {
  const steps: string[] = [];
  const install = ctx.project.install?.commands?.[0];
  if (install) {
    steps.push(`1. Install ${escapeMd(ctx.project.name)}:\n\n${codeBlock(install.command, 'sh', '   ')}`);
  } else {
    steps.push(
      `1. Install ${escapeMd(ctx.project.name)} with ${mdLink('the install guide', pageUrl(ctx, 'install'))}.`,
    );
  }
  if (details.checkCommand) {
    steps.push(`${steps.length + 1}. Check that it works:\n\n${codeBlock(details.checkCommand, 'sh', '   ')}`);
  }
  const run = firstRun(details);
  if (run) {
    const lead = run.description ? escapeMd(run.description) : 'Run your first command:';
    steps.push(`${steps.length + 1}. ${lead}\n\n${codeBlock(run.command, 'sh', '   ')}`);
  }
  steps.push(
    `${steps.length + 1}. Read ${mdLink('the commands reference', pageUrl(ctx, 'commands'))} for every command and option.`,
  );
  return ['## Quick start', '<Steps>', steps.join('\n\n'), '</Steps>'].join('\n\n');
}

function homePage(ctx: TemplateContext, details: CliDetails, docs: PageSpec[]): PageSpec {
  const { project } = ctx;
  const components = ['LinkButton', 'Steps'];
  const parts: string[] = [escapeMd(project.summary)];

  const meta = [`Type: ${TYPE_LABELS[project.type]}.`];
  if (details.bin) meta.push(`Command: ${inlineCode(details.bin)}.`);
  if (project.license) meta.push(`License: ${escapeMd(project.license)}.`);
  parts.push(meta.join(' '));

  const changelogText = project.changelogFile ? readRepoFile(ctx, project.changelogFile) : undefined;
  const latest = changelogText ? latestRelease(changelogText) : undefined;
  if (latest) {
    components.push('Badge');
    parts.push(`<Badge text=${jsxString(`Latest release: ${latest}`)} variant="note" size="large" />`);
  }

  parts.push(
    [
      linkButton(pageUrl(ctx, 'install'), 'Install', { icon: 'download', iconPlacement: 'start' }),
      linkButton(pageUrl(ctx, 'commands'), 'Commands reference', { variant: 'secondary', icon: 'list-format' }),
      linkButton(project.repoUrl, 'Source code', { variant: 'minimal', icon: 'github', iconPlacement: 'start' }),
    ].join('\n'),
  );

  const cards = featureCards(details);
  if (cards !== '') {
    components.push('Card', 'CardGrid');
    parts.push(cards);
  }

  parts.push(quickStart(ctx, details));

  const shots = screenshotsMarkdown(ctx);
  if (shots.body !== '') parts.push('## Screenshots', shots.body);

  if (docs.length > 0) {
    components.push('CardGrid', 'LinkCard');
    const linkCards = docs.map(
      page =>
        `<LinkCard title=${jsxString(escapeHtml(page.title))} href=${jsxString(pageUrl(ctx, page.slug))}${
          page.description ? ` description=${jsxString(escapeHtml(page.description))}` : ''
        } />`,
    );
    parts.push('## Documentation', ['<CardGrid>', ...linkCards, '</CardGrid>'].join('\n\n'));
  }

  parts.push('## Links', projectLinks(ctx));

  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    format: 'mdx',
    order: ORDER.home,
    body: `${importComponents(components)}\n\n${parts.join('\n\n')}\n`,
    assets: shots.assets,
  };
}

function installPage(ctx: TemplateContext, details: CliDetails): PageSpec {
  const { project } = ctx;
  const install = project.install;
  const components = new Set<string>();
  const parts: string[] = [];

  if (details.requirements.length > 0) {
    parts.push(aside('note', 'Before you start', details.requirements.map(item => `- ${escapeMd(item)}`).join('\n')));
  }

  const commands = install?.commands ?? [];
  if (commands.length > 0) {
    parts.push('## Install');
    if (commands.length === 1 && commands[0]) {
      const only = commands[0];
      if (only.label) parts.push(`${escapeMd(only.label)}:`);
      parts.push(codeBlock(only.command));
    } else {
      components.add('Tabs').add('TabItem');
      const tabs = commands.map(
        (item, index) =>
          `<TabItem label=${jsxString(installLabel(item.label, item.command, index))} icon="${installIcon(item.command)}">\n\n${codeBlock(item.command)}\n\n</TabItem>`,
      );
      parts.push(['<Tabs syncKey="install-method">', ...tabs, '</Tabs>'].join('\n\n'));
    }
  }

  if (install?.url) {
    components.add('LinkButton');
    parts.push(
      commands.length > 0 ? '## Download' : '## Install',
      'Download a ready-made build:',
      linkButton(install.url, 'Download', { icon: 'download', iconPlacement: 'start' }),
    );
  }

  if (project.storeLinks && project.storeLinks.length > 0) {
    components.add('CardGrid').add('LinkCard');
    const cards = project.storeLinks.map(
      link => `<LinkCard title=${jsxString(escapeHtml(link.label))} href=${jsxString(link.url)} />`,
    );
    parts.push('## Package pages', ['<CardGrid>', ...cards, '</CardGrid>'].join('\n\n'));
  }

  if (install?.notes) parts.push(escapeMd(install.notes));

  if (commands.length === 0 && !install?.url) {
    parts.push(
      aside(
        'caution',
        'Install steps are not listed yet',
        `See ${mdLink('the README', `${repoBase(ctx)}#readme`)} for how to install ${escapeMd(project.name)}.`,
      ),
    );
  }

  if (details.bins.length > 1) {
    parts.push(`This package adds these commands: ${details.bins.map(name => inlineCode(name)).join(', ')}.`);
  }

  if (details.checkCommand) {
    components.add('Steps');
    parts.push(
      '## Check the install',
      [
        '<Steps>',
        `1. Open a new terminal window.`,
        `2. Run this command:\n\n${codeBlock(details.checkCommand, 'sh', '   ')}`,
        '3. If the terminal says the command is not found, close the terminal, open it again, and retry.',
        '</Steps>',
      ].join('\n\n'),
    );
  }

  parts.push(
    '## Next steps',
    [
      `- ${mdLink('Commands reference', pageUrl(ctx, 'commands'))}`,
      `- ${mdLink('Report an install problem', `${repoBase(ctx)}/issues`)}`,
    ].join('\n'),
  );

  const header = components.size > 0 ? `${importComponents([...components])}\n\n` : '';
  return {
    slug: 'install',
    title: 'Install',
    description: `How to install ${project.name}.`,
    format: components.size > 0 ? 'mdx' : 'md',
    order: ORDER.install,
    body: `${header}${parts.join('\n\n')}\n`,
  };
}

function commandsPage(ctx: TemplateContext, details: CliDetails): PageSpec {
  const parts: string[] = [];
  if (details.commands.length === 0 && details.globalOptions.length === 0) {
    parts.push(
      aside(
        'note',
        'No commands are listed yet',
        `See ${mdLink('the README', `${repoBase(ctx)}#readme`)} for how to use ${escapeMd(ctx.project.name)}.`,
      ),
    );
  }

  if (details.commands.length > 0) {
    parts.push(
      '## Summary',
      mdTable(
        ['Command', 'What it does'],
        details.commands.map(entry => [usageOf(entry, details.bin) ?? entry.name, entry.summary]),
      ),
    );
  }

  if (details.globalOptions.length > 0) {
    parts.push('## Global options', 'These options work with every command.', optionsTable(details.globalOptions));
  }

  for (const entry of details.commands) {
    parts.push(`## ${escapeMd(entry.name)}`, escapeMd(entry.summary));
    const usage = usageOf(entry, details.bin);
    if (usage) parts.push('Usage:', codeBlock(usage));
    if (entry.options.length > 0) parts.push(`### Options for ${escapeMd(entry.name)}`, optionsTable(entry.options));
    if (entry.examples.length > 0) {
      parts.push(`### Examples for ${escapeMd(entry.name)}`);
      for (const example of entry.examples) {
        if (example.description) parts.push(escapeMd(example.description));
        parts.push(codeBlock(example.command));
      }
    }
  }

  return {
    slug: 'commands',
    title: 'Commands reference',
    label: 'Commands',
    description: `Every command and option of ${ctx.project.name}.`,
    order: ORDER.commands,
    body: `${parts.join('\n\n')}\n`,
  };
}

/** Docs landing page. Undefined when docsDir already has an index page. */
function docsLanding(ctx: TemplateContext, docs: PageSpec[]): PageSpec | undefined {
  if (docs.some(page => page.slug === 'docs')) return undefined;
  const base = {
    slug: 'docs',
    title: 'Documentation',
    label: 'Docs',
    description: `Guides for ${ctx.project.name}.`,
    order: ORDER.docsLanding,
  };
  if (docs.length === 0) {
    return {
      ...base,
      body: [
        `The full guide for ${escapeMd(ctx.project.name)} is in ${mdLink('the README', `${repoBase(ctx)}#readme`)}.`,
        `For every command and option, see ${mdLink('the commands reference', pageUrl(ctx, 'commands'))}.`,
        '',
      ].join('\n\n'),
    };
  }
  const cards = docs.map(
    page =>
      `<LinkCard title=${jsxString(escapeHtml(page.title))} href=${jsxString(pageUrl(ctx, page.slug))}${
        page.description ? ` description=${jsxString(escapeHtml(page.description))}` : ''
      } />`,
  );
  return {
    ...base,
    format: 'mdx',
    body: [
      importComponents(['CardGrid', 'LinkCard']),
      `Guides for ${escapeMd(ctx.project.name)}. Pick a topic.`,
      ['<CardGrid>', ...cards, '</CardGrid>'].join('\n\n'),
      `For every command and option, see ${mdLink('the commands reference', pageUrl(ctx, 'commands'))}.`,
      '',
    ].join('\n\n'),
  };
}

function changelogOrFallback(ctx: TemplateContext): PageSpec {
  const page = changelogPage(ctx, ORDER.changelog);
  if (page) return page;
  return {
    slug: 'changelog',
    title: 'Changelog',
    description: `Changes in each release of ${ctx.project.name}.`,
    order: ORDER.changelog,
    body: `Release notes for ${escapeMd(ctx.project.name)} are on ${mdLink('GitHub Releases', `${repoBase(ctx)}/releases`)}.\n`,
  };
}

/** Fail clearly when an install command is missing its required command field. */
function validateInstallCommands(project: ProjectConfig): void {
  const commands = project.install?.commands;
  if (!commands) return;
  for (const [index, item] of commands.entries()) {
    if (!item || typeof item.command !== 'string' || item.command.trim() === '') {
      throw new Error(`${project.slug}: install.commands[${index}].command must be a non-empty string`);
    }
  }
}

export function pages(ctx: TemplateContext): PageSpec[] {
  validateInstallCommands(ctx.project);
  const details = readCliDetails(ctx);
  const docs = docsPages(ctx, ORDER.docs);
  const landing = docsLanding(ctx, docs);
  const list: (PageSpec | undefined)[] = [
    homePage(ctx, details, docs),
    installPage(ctx, details),
    commandsPage(ctx, details),
    landing,
    ...docs,
    changelogOrFallback(ctx),
    privacyPage(ctx),
    termsPage(ctx),
  ];
  return list.filter((page): page is PageSpec => page !== undefined);
}
