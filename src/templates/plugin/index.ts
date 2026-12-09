/**
 * Page set for agents and Claude plugins (type 'plugin').
 *
 * Required pages (contract 2026-12-09): home, skills and agents list, install, changelog.
 * Also added when the data exists: screenshots, docs, privacy, terms. A support page is always added.
 *
 * The plugin folder is read for skills, agents, commands, hooks, MCP servers,
 * version and CHANGELOG.md (see ./discover.ts). Values in project.details are
 * merged on top. An item listed in details wins over a discovered item with the same name.
 *
 * project.details shape (every field is optional):
 *   pluginName       string   Plugin name, used in "/<plugin>:<skill>". Default: plugin.json name,
 *                             else the name in a "claude plugin install <name>@<marketplace>" command.
 *   marketplace      string   Marketplace source for "claude plugin marketplace add", e.g. "owner/repo".
 *   marketplaceName  string   Marketplace name used after "@". Default: the name in the install command,
 *                             else the repo part of marketplace.
 *   pluginPath       string   Plugin folder, relative to the project folder. Default: the project folder.
 *   discover         boolean  Set false to skip reading the plugin folder. Default: true.
 *   skills, agents, commands, hooks, mcpServers
 *                    { name: string; summary?: string }[]
 *   features         string[] Short feature lines for the home page.
 *   worksWith        string[] Other agent tools that can load the plugin.
 */
import { aside, escapeMd, mdLink, splitFrontmatter, takeH1 } from '../../build/markdown.ts';
import { TYPE_LABELS } from '../../config/types.ts';
import {
  changelogPage,
  docsPages,
  pageUrl,
  privacyPage,
  projectLinks,
  resolveInRepo,
  screenshotsMarkdown,
  supportPage,
  termsPage,
} from '../shared.ts';
import type { PageSpec, TemplateContext } from '../types.ts';
import { type DiscoveredPlugin, discoverPlugin, isRecord, type PluginItem } from './discover.ts';

const ITEM_KINDS = ['skills', 'agents', 'commands', 'hooks', 'mcpServers'] as const;
type ItemKind = (typeof ITEM_KINDS)[number];

export interface PluginDetails {
  pluginName?: string;
  marketplace?: string;
  marketplaceName?: string;
  pluginPath?: string;
  discover: boolean;
  skills: PluginItem[];
  agents: PluginItem[];
  commands: PluginItem[];
  hooks: PluginItem[];
  mcpServers: PluginItem[];
  features: string[];
  worksWith: string[];
}

const KIND_INFO: Record<ItemKind, { heading: string; one: string; many: string; icon: string; anchor: string }> = {
  skills: { heading: 'Skills', one: 'skill', many: 'skills', icon: 'puzzle', anchor: 'skills' },
  agents: { heading: 'Agents', one: 'agent', many: 'agents', icon: 'rocket', anchor: 'agents' },
  commands: { heading: 'Commands', one: 'command', many: 'commands', icon: 'pencil', anchor: 'commands' },
  hooks: { heading: 'Hooks', one: 'hook event', many: 'hook events', icon: 'setting', anchor: 'hooks' },
  mcpServers: { heading: 'MCP servers', one: 'MCP server', many: 'MCP servers', icon: 'laptop', anchor: 'mcp-servers' },
};

function fail(ctx: TemplateContext, message: string): never {
  throw new Error(`${ctx.project.slug}: details.${message}`);
}

function optionalString(ctx: TemplateContext, details: Record<string, unknown>, key: string): string | undefined {
  const value = details[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') fail(ctx, `${key} must be a non-empty string`);
  return value.trim();
}

function stringList(ctx: TemplateContext, details: Record<string, unknown>, key: string): string[] {
  const value = details[key];
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || item.trim() === '')) {
    fail(ctx, `${key} must be a list of non-empty strings`);
  }
  return value.map(item => (item as string).trim());
}

function itemList(ctx: TemplateContext, details: Record<string, unknown>, key: ItemKind): PluginItem[] {
  const value = details[key];
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(ctx, `${key} must be a list of { name, summary } objects`);
  return value.map((item, index) => {
    if (!isRecord(item) || typeof item.name !== 'string' || item.name.trim() === '') {
      fail(ctx, `${key}[${index}].name must be a non-empty string`);
    }
    if (item.summary !== undefined && typeof item.summary !== 'string') {
      fail(ctx, `${key}[${index}].summary must be a string`);
    }
    return { name: item.name.trim(), summary: typeof item.summary === 'string' ? item.summary.trim() : '' };
  });
}

/** Read and check project.details for this type. Throws on a wrong shape. */
export function parseDetails(ctx: TemplateContext): PluginDetails {
  const raw = ctx.project.details ?? {};
  const discover = raw.discover ?? true;
  if (typeof discover !== 'boolean') fail(ctx, 'discover must be true or false');
  return {
    pluginName: optionalString(ctx, raw, 'pluginName'),
    marketplace: optionalString(ctx, raw, 'marketplace'),
    marketplaceName: optionalString(ctx, raw, 'marketplaceName'),
    pluginPath: optionalString(ctx, raw, 'pluginPath'),
    discover,
    skills: itemList(ctx, raw, 'skills'),
    agents: itemList(ctx, raw, 'agents'),
    commands: itemList(ctx, raw, 'commands'),
    hooks: itemList(ctx, raw, 'hooks'),
    mcpServers: itemList(ctx, raw, 'mcpServers'),
    features: stringList(ctx, raw, 'features'),
    worksWith: stringList(ctx, raw, 'worksWith'),
  };
}

/** Items from details win over discovered items with the same name. */
function mergeItems(configured: PluginItem[], discovered: PluginItem[]): PluginItem[] {
  const byName = new Map<string, PluginItem>();
  for (const item of discovered) byName.set(item.name, item);
  for (const item of configured) {
    const found = byName.get(item.name);
    byName.set(item.name, { name: item.name, summary: item.summary || found?.summary || '' });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

interface PluginModel {
  details: PluginDetails;
  found: DiscoveredPlugin;
  items: Record<ItemKind, PluginItem[]>;
  pluginName?: string;
  marketplaceName?: string;
}

const EMPTY_PLUGIN: DiscoveredPlugin = {
  skills: [],
  agents: [],
  commands: [],
  hooks: [],
  mcpServers: [],
};

/** "claude plugin install <name>@<marketplace>" in the configured install commands. */
function installTarget(ctx: TemplateContext): { name: string; marketplace?: string } | undefined {
  for (const item of ctx.project.install?.commands ?? []) {
    const match = /\bplugin\s+install\s+([\w.-]+)(?:@([\w.-]+))?/.exec(item.command);
    if (match?.[1]) return { name: match[1], marketplace: match[2] };
  }
  return undefined;
}

function buildModel(ctx: TemplateContext): PluginModel {
  const details = parseDetails(ctx);
  let found = EMPTY_PLUGIN;
  if (details.discover) {
    const root = details.pluginPath ? resolveInRepo(ctx.projectRoot, details.pluginPath) : ctx.projectRoot;
    resolveInRepo(ctx.repoRoot, root);
    found = discoverPlugin(root);
  }
  const items = Object.fromEntries(ITEM_KINDS.map(kind => [kind, mergeItems(details[kind], found[kind])])) as Record<
    ItemKind,
    PluginItem[]
  >;
  const target = installTarget(ctx);
  const marketplaceRepo = details.marketplace
    ?.replace(/\.git$/, '')
    .split(/[/\\]/)
    .filter(Boolean)
    .pop();
  return {
    details,
    found,
    items,
    pluginName: details.pluginName ?? found.name ?? target?.name,
    marketplaceName: details.marketplaceName ?? target?.marketplace ?? marketplaceRepo,
  };
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** A JSX attribute value that is safe in MDX. */
function jsxString(value: string): string {
  return `{${JSON.stringify(value)}}`;
}

/** Inline code with backticks removed, so it cannot break out of the span. */
function code(text: string): string {
  return `\`${text.replace(/`/g, '')}\``;
}

function invocation(model: PluginModel, kind: ItemKind, name: string): string {
  if ((kind === 'skills' || kind === 'commands') && model.pluginName && !name.includes(':')) {
    return `/${model.pluginName}:${name}`;
  }
  return kind === 'skills' || kind === 'commands' ? `/${name}` : name;
}

function homePage(ctx: TemplateContext, model: PluginModel): PageSpec {
  const { project } = ctx;
  const facts = [`Type: ${TYPE_LABELS[project.type]}.`];
  if (model.found.version) facts.push(`Version: ${escapeMd(model.found.version)}.`);
  if (model.pluginName) facts.push(`Plugin name: ${code(model.pluginName)}.`);

  const parts: string[] = [
    "import { Card, CardGrid, LinkButton } from '@astrojs/starlight/components';",
    escapeMd(project.summary),
    facts.join(' '),
    [
      `<LinkButton href=${jsxString(pageUrl(ctx, 'install'))} icon="right-arrow">Install</LinkButton>`,
      `<LinkButton href=${jsxString(pageUrl(ctx, 'skills'))} variant="secondary" icon="list-format">Skills and agents</LinkButton>`,
      `<LinkButton href=${jsxString(project.repoUrl)} variant="secondary" icon="github">Source code</LinkButton>`,
    ].join(' '),
  ];

  const kinds = ITEM_KINDS.filter(kind => model.items[kind].length > 0);
  if (kinds.length > 0) {
    parts.push('## What it includes');
    const cards = kinds.map(kind => {
      const info = KIND_INFO[kind];
      const list = model.items[kind];
      const names = list
        .slice(0, 3)
        .map(item => code(item.name))
        .join(', ');
      const more = list.length > 3 ? `, and ${list.length - 3} more` : '';
      return [
        `<Card title=${jsxString(info.heading)} icon="${info.icon}">`,
        '',
        `${plural(list.length, info.one, info.many)}: ${names}${more}.`,
        '',
        mdLink(`See all ${info.many}`, `${pageUrl(ctx, 'skills')}#${info.anchor}`),
        '',
        '</Card>',
      ].join('\n');
    });
    parts.push(['<CardGrid>', ...cards, '</CardGrid>'].join('\n\n'));
  }

  if (model.details.features.length > 0) {
    parts.push('## Features', model.details.features.map(feature => `- ${escapeMd(feature)}`).join('\n'));
  }
  if (model.details.worksWith.length > 0) {
    parts.push(
      '## Works with',
      `Besides Claude Code, this plugin can be used with: ${model.details.worksWith.map(escapeMd).join(', ')}.`,
    );
  }
  parts.push('## Links', projectLinks(ctx));

  return {
    slug: '',
    title: project.name,
    description: project.summary,
    label: 'Overview',
    order: 0,
    format: 'mdx',
    body: `${parts.join('\n\n')}\n`,
  };
}

function itemLines(model: PluginModel, kind: ItemKind): string {
  return model.items[kind]
    .map(item => {
      const label = code(invocation(model, kind, item.name));
      return item.summary ? `- ${label}: ${escapeMd(item.summary)}` : `- ${label}`;
    })
    .join('\n');
}

function skillsPage(ctx: TemplateContext, model: PluginModel): PageSpec {
  const kinds = ITEM_KINDS.filter(kind => model.items[kind].length > 0);
  const parts: string[] = [];
  if (kinds.length === 0) {
    parts.push(
      aside(
        'note',
        'Not listed yet',
        `The skills and agents of ${escapeMd(ctx.project.name)} are not listed here yet. See ${mdLink('the source code', ctx.project.repoUrl)}.`,
      ),
    );
    return {
      slug: 'skills',
      title: 'Skills and agents',
      description: `What ${ctx.project.name} adds to your agent.`,
      order: 10,
      body: `${parts.join('\n')}\n`,
    };
  }

  const counts = kinds.map(kind => plural(model.items[kind].length, KIND_INFO[kind].one, KIND_INFO[kind].many));
  parts.push(`${escapeMd(ctx.project.name)} adds ${counts.join(', ')}.`);

  for (const kind of kinds) {
    parts.push(`## ${KIND_INFO[kind].heading}`);
    if (kind === 'skills') {
      parts.push('Claude uses a skill on its own when your request fits. You can also type its name to run it.');
    } else if (kind === 'agents') {
      parts.push('Claude can hand work to an agent. Each agent has its own instructions and tools.');
    } else if (kind === 'commands') {
      parts.push('Type a command in Claude Code to run it.');
    } else if (kind === 'hooks') {
      parts.push(
        aside(
          'caution',
          'Hooks run commands on your computer',
          'Hooks run automatically when the listed events happen. Read them in the source code before you install.',
        ),
      );
    } else {
      parts.push('Claude Code starts these servers and uses their tools when they are needed.');
    }
    parts.push(itemLines(model, kind));
  }

  return {
    slug: 'skills',
    title: 'Skills and agents',
    description: `The skills, agents and other parts that ${ctx.project.name} adds.`,
    order: 10,
    body: `${parts.join('\n\n')}\n`,
  };
}

function shellBlock(lines: string[], lang = 'sh'): string {
  return [`\`\`\`${lang}`, ...lines, '```'].join('\n');
}

/** Indent a block so it belongs to an ordered list item. */
function indent(block: string): string {
  return block
    .split('\n')
    .map(line => (line === '' ? '' : `   ${line}`))
    .join('\n');
}

function stepsBlock(steps: { text: string; block?: string }[]): string {
  const items = steps.map((step, index) =>
    step.block ? `${index + 1}. ${step.text}\n\n${indent(step.block)}` : `${index + 1}. ${step.text}`,
  );
  return ['<Steps>', ...items, '</Steps>'].join('\n\n');
}

const CHECK_STEP = {
  text: 'Start a new Claude Code session. Run `/plugin` to check that the plugin is installed and turned on.',
};

function installPage(ctx: TemplateContext, model: PluginModel): PageSpec {
  const { project } = ctx;
  const { marketplace } = model.details;
  const parts = ["import { Aside, LinkButton, Steps, TabItem, Tabs } from '@astrojs/starlight/components';"];
  parts.push(`${escapeMd(project.name)} is a plugin for Claude Code. Install it once, then use it in every session.`);

  if (marketplace && model.pluginName && model.marketplaceName) {
    const target = `${model.pluginName}@${model.marketplaceName}`;
    const terminal = stepsBlock([
      {
        text: 'Add the marketplace. You do this only once.',
        block: shellBlock([`claude plugin marketplace add ${marketplace}`]),
      },
      { text: 'Install the plugin.', block: shellBlock([`claude plugin install ${target}`]) },
      CHECK_STEP,
    ]);
    const session = stepsBlock([
      {
        text: 'In a Claude Code session, add the marketplace.',
        block: shellBlock([`/plugin marketplace add ${marketplace}`], 'text'),
      },
      { text: 'Install the plugin.', block: shellBlock([`/plugin install ${target}`], 'text') },
      CHECK_STEP,
    ]);
    parts.push(
      '## Install',
      [
        '<Tabs syncKey="plugin-install">',
        '<TabItem label="In a terminal">',
        terminal,
        '</TabItem>',
        '<TabItem label="Inside Claude Code">',
        session,
        '</TabItem>',
        '</Tabs>',
      ].join('\n\n'),
    );
  } else if (project.install?.commands && project.install.commands.length > 0) {
    const steps = project.install.commands.map(item => ({
      text: item.label ? `${escapeMd(item.label)}:` : 'Run this command in a terminal.',
      block: shellBlock([item.command]),
    }));
    parts.push('## Install', stepsBlock([...steps, CHECK_STEP]));
  } else {
    parts.push(
      '## Install',
      [
        '<Aside type="caution" title="Install steps needed">',
        '',
        `Install steps are not written yet. See ${mdLink('the source code', project.repoUrl)} for now.`,
        '',
        '</Aside>',
      ].join('\n'),
    );
  }

  if (project.install?.url) {
    parts.push(`<LinkButton href=${jsxString(project.install.url)} icon="external">Download</LinkButton>`);
  }
  if (project.install?.notes) parts.push(escapeMd(project.install.notes));
  if (project.storeLinks && project.storeLinks.length > 0) {
    parts.push(
      '## Other places to get it',
      project.storeLinks.map(link => `- ${mdLink(link.label, link.url)}`).join('\n'),
    );
  }
  if (model.details.worksWith.length > 0) {
    parts.push(
      '## Other agent tools',
      `This plugin also works with ${model.details.worksWith.map(escapeMd).join(', ')}. See each tool's own guide for how to add a plugin.`,
    );
  }

  parts.push(
    '## Update or remove',
    'Run `/plugin` in Claude Code to see your plugins. From there you can update, turn off or remove this plugin.',
  );
  if (model.items.hooks.length > 0 || model.items.mcpServers.length > 0) {
    parts.push(
      [
        '<Aside type="caution" title="This plugin runs programs">',
        '',
        `It adds hooks or MCP servers that run on your computer. ${mdLink('See what they are', `${pageUrl(ctx, 'skills')}#${model.items.hooks.length > 0 ? 'hooks' : 'mcp-servers'}`)} before you install.`,
        '',
        '</Aside>',
      ].join('\n'),
    );
  }

  return {
    slug: 'install',
    title: 'Install',
    description: `How to install ${project.name} in Claude Code.`,
    order: 20,
    format: 'mdx',
    body: `${parts.join('\n\n')}\n`,
  };
}

function changelog(ctx: TemplateContext, model: PluginModel): PageSpec {
  const fromConfig = changelogPage(ctx);
  if (fromConfig) return fromConfig;
  const releases = mdLink('the releases page', `${ctx.project.repoUrl.replace(/\/+$/, '')}/releases`);
  const base = {
    slug: 'changelog',
    title: 'Changelog',
    description: `Changes in each release of ${ctx.project.name}.`,
    order: 80,
  };
  if (model.found.changelog !== undefined) {
    const { body } = takeH1(splitFrontmatter(model.found.changelog).body);
    return { ...base, body: body.trim() === '' ? 'No releases yet.\n' : body };
  }
  return { ...base, body: `No changelog has been written yet. See ${releases} for past versions.\n` };
}

function screenshotsPage(ctx: TemplateContext): PageSpec | undefined {
  if (!ctx.project.screenshots || ctx.project.screenshots.length === 0) return undefined;
  const { body, assets } = screenshotsMarkdown(ctx);
  return {
    slug: 'screenshots',
    title: 'Screenshots',
    description: `Pictures of ${ctx.project.name} in use.`,
    order: 30,
    body: `${body}\n`,
    assets,
  };
}

export function pages(ctx: TemplateContext): PageSpec[] {
  const model = buildModel(ctx);
  const list = [
    homePage(ctx, model),
    skillsPage(ctx, model),
    installPage(ctx, model),
    screenshotsPage(ctx),
    ...docsPages(ctx),
    changelog(ctx, model),
    privacyPage(ctx),
    termsPage(ctx),
    supportPage(ctx),
  ];
  return list.filter((page): page is PageSpec => page !== undefined);
}
