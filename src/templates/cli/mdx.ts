/**
 * Small helpers for writing Markdown and MDX safely from config text.
 * Config text is never trusted as markup.
 */
import { escapeMd } from '../../build/markdown.ts';

/** Starlight icon names used by this template (all built in). */
export type CliIcon =
  | 'approve-check'
  | 'analytics'
  | 'download'
  | 'external'
  | 'github'
  | 'homebrew'
  | 'bun'
  | 'deno'
  | 'list-format'
  | 'nix'
  | 'npm'
  | 'open-book'
  | 'pnpm'
  | 'puzzle'
  | 'right-arrow'
  | 'rocket'
  | 'setting'
  | 'star';

/** Escape text for places where Starlight renders a prop with set:html (Card and LinkCard titles). */
export function escapeHtml(text: string): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, char => map[char] ?? char);
}

/**
 * A JSX attribute value holding a string, for example {"text"}.
 * Braces and angle brackets become \u escapes, so MDX never sees them.
 */
export function jsxString(text: string): string {
  const literal = JSON.stringify(text).replace(
    /[{}<>]/g,
    char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return `{${literal}}`;
}

/** A fenced code block whose fence is longer than any backtick run inside. Each line gets `indent`. */
export function codeBlock(code: string, lang = 'sh', indent = ''): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map(run => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return [`${fence}${lang}`, ...code.split(/\r?\n/), fence]
    .map(line => (line === '' ? '' : `${indent}${line}`))
    .join('\n');
}

/** Inline code that is safe in a Markdown table cell. */
export function inlineCode(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length));
  const ticks = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${text.replace(/\|/g, '\\|')}${pad}${ticks}`;
}

/** One table row: cells are already Markdown (escape them first). */
export function rawRow(cells: string[]): string {
  return `| ${cells.join(' | ')} |`;
}

export interface ButtonOptions {
  variant?: 'primary' | 'secondary' | 'minimal';
  icon?: CliIcon;
  iconPlacement?: 'start' | 'end';
}

/** A Starlight LinkButton. The label is plain text. */
export function linkButton(href: string, label: string, options: ButtonOptions = {}): string {
  const attrs = [`href=${jsxString(href)}`];
  if (options.variant) attrs.push(`variant="${options.variant}"`);
  if (options.icon) attrs.push(`icon="${options.icon}"`);
  if (options.iconPlacement) attrs.push(`iconPlacement="${options.iconPlacement}"`);
  return `<LinkButton ${attrs.join(' ')}>${escapeMd(label)}</LinkButton>`;
}

/** Import line for Starlight components. */
export function importComponents(names: string[]): string {
  return `import { ${[...new Set(names)].sort().join(', ')} } from '@astrojs/starlight/components';`;
}

/** The first "## " heading of a changelog body, with Markdown links reduced to their text. */
export function latestRelease(changelogBody: string): string | undefined {
  const match = /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(changelogBody);
  const text = match?.[1]?.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return text === undefined || text === '' ? undefined : text;
}
