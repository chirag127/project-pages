/**
 * Small helpers for writing MDX safely from config text.
 * Config text is never trusted as markup.
 */
import { escapeMd } from '../../build/markdown.ts';

/** Starlight icon names used by this template (all built in). */
export type LibraryIcon =
  | 'approve-check'
  | 'bun'
  | 'deno'
  | 'document'
  | 'download'
  | 'external'
  | 'github'
  | 'information'
  | 'list-format'
  | 'npm'
  | 'open-book'
  | 'pnpm'
  | 'puzzle'
  | 'right-arrow'
  | 'rocket'
  | 'seti:python'
  | 'seti:rust'
  | 'seti:yarn'
  | 'setting'
  | 'star';

/** Escape text for props that Starlight renders with set:html (Card and LinkCard titles). */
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

/** A fenced code block whose fence is longer than any backtick run inside. */
export function codeBlock(code: string, lang: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map(run => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return [`${fence}${lang}`, ...code.replace(/\s+$/, '').split(/\r?\n/), fence].join('\n');
}

/** Inline code. In a table cell, pipes are escaped so they do not split the cell. */
export function inlineCode(text: string, inTable = false): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length));
  const ticks = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  const body = inTable ? text.replace(/\|/g, '\\|') : text;
  return `${ticks}${pad}${body}${pad}${ticks}`;
}

/** One table row. Cells must already be safe Markdown. */
export function rawRow(cells: string[]): string {
  return `| ${cells.join(' | ')} |`;
}

/** Indent every non-empty line, for content inside a list item. */
export function indentLines(text: string, indent: string): string {
  return text
    .split('\n')
    .map(line => (line === '' ? '' : `${indent}${line}`))
    .join('\n');
}

export interface ButtonOptions {
  variant?: 'primary' | 'secondary' | 'minimal';
  icon?: LibraryIcon;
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

/** A Starlight LinkCard. Title and description are plain text. */
export function linkCard(href: string, title: string, description?: string): string {
  const attrs = [`title=${jsxString(escapeHtml(title))}`];
  if (description) attrs.push(`description=${jsxString(escapeHtml(description))}`);
  attrs.push(`href=${jsxString(href)}`);
  return `<LinkCard ${attrs.join(' ')} />`;
}

/** Import line for Starlight components. */
export function importComponents(names: Iterable<string>): string {
  return `import { ${[...new Set(names)].sort().join(', ')} } from '@astrojs/starlight/components';`;
}

/** The first "## " heading of a changelog body, with Markdown links reduced to their text. */
export function latestRelease(changelogBody: string): string | undefined {
  const match = /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(changelogBody);
  const text = match?.[1]?.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return text === undefined || text === '' ? undefined : text;
}
