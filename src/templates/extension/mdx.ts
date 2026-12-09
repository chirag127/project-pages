/**
 * Small helpers for writing MDX safely from config text.
 * Config text is never trusted as markup: JSX props and children get string
 * literals, and props Starlight renders with set:html are HTML-escaped first.
 */

/** Starlight icon names used by this template (all built in). */
export type ExtensionIcon =
  | 'approve-check'
  | 'chrome'
  | 'comment'
  | 'document'
  | 'download'
  | 'edge'
  | 'external'
  | 'firefox'
  | 'github'
  | 'information'
  | 'list-format'
  | 'open-book'
  | 'padlock'
  | 'puzzle'
  | 'right-arrow'
  | 'rocket'
  | 'safari'
  | 'setting'
  | 'star';

/** Escape text for places where Starlight renders a prop with set:html (Card and LinkCard). */
export function escapeHtml(text: string): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, char => map[char] ?? char);
}

/**
 * A JSX expression holding a string, for example {"text"}.
 * Braces and angle brackets become \u escapes, so MDX never sees them.
 */
export function jsxString(text: string): string {
  const literal = JSON.stringify(text).replace(
    /[{}<>]/g,
    char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return `{${literal}}`;
}

/** Indent every non-empty line, for content inside a numbered list item. */
export function indent(text: string, prefix = '   '): string {
  return text
    .split('\n')
    .map(line => (line === '' ? '' : `${prefix}${line}`))
    .join('\n');
}

/** A fenced code block whose fence is longer than any backtick run inside. */
export function codeBlock(code: string, lang = 'sh'): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map(run => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${lang}\n${code}\n${fence}`;
}

export interface ButtonOptions {
  variant?: 'primary' | 'secondary' | 'minimal';
  icon?: ExtensionIcon;
  iconPlacement?: 'start' | 'end';
}

/** A Starlight LinkButton. The label is plain text. */
export function linkButton(href: string, label: string, options: ButtonOptions = {}): string {
  const attrs = [`href=${jsxString(href)}`];
  if (options.variant) attrs.push(`variant="${options.variant}"`);
  if (options.icon) attrs.push(`icon="${options.icon}"`);
  if (options.iconPlacement) attrs.push(`iconPlacement="${options.iconPlacement}"`);
  return `<LinkButton ${attrs.join(' ')}>${jsxString(label)}</LinkButton>`;
}

/** A Starlight Badge. */
export function badge(text: string, variant: 'note' | 'success' | 'default' = 'default'): string {
  return `<Badge text=${jsxString(text)} variant="${variant}" />`;
}

/** A Starlight Card. The body is Markdown that is already escaped. */
export function card(title: string, body: string, icon: ExtensionIcon): string {
  const inner = body === '' ? '' : `\n\n${body}\n\n`;
  return `<Card title=${jsxString(escapeHtml(title))} icon="${icon}">${inner}</Card>`;
}

/** A Starlight LinkCard. */
export function linkCard(title: string, href: string, description?: string): string {
  const attrs = [`title=${jsxString(escapeHtml(title))}`, `href=${jsxString(href)}`];
  if (description) attrs.push(`description=${jsxString(escapeHtml(description))}`);
  return `<LinkCard ${attrs.join(' ')} />`;
}

/** A Starlight Aside. The body is Markdown that is already escaped. */
export function asideBlock(type: 'note' | 'tip' | 'caution' | 'danger', title: string, body: string): string {
  return `<Aside type="${type}" title=${jsxString(title)}>\n\n${body}\n\n</Aside>`;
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
