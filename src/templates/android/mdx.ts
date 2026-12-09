/**
 * Small helpers for writing MDX safely from config text.
 * Config text is never trusted as markup.
 */
import { escapeMd } from '../../build/markdown.ts';

/** Starlight icon names used by this template (all built in). */
export type AndroidIcon =
  | 'approve-check'
  | 'document'
  | 'download'
  | 'external'
  | 'github'
  | 'list-format'
  | 'mobile-android'
  | 'open-book'
  | 'padlock'
  | 'puzzle'
  | 'rocket'
  | 'seti:image'
  | 'setting'
  | 'star';

/** Escape text for props that Starlight renders with set:html (Card and LinkCard titles). */
export function escapeHtml(text: string): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, char => map[char] ?? char);
}

/**
 * A JSX attribute value or child expression holding a string, for example {"text"}.
 * Braces and angle brackets become \u escapes, so MDX never sees them.
 */
export function jsxString(text: string): string {
  const literal = JSON.stringify(text).replace(
    /[{}<>]/g,
    char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return `{${literal}}`;
}

/** Import line for Starlight components. */
export function importComponents(names: string[]): string {
  return `import { ${[...new Set(names)].sort().join(', ')} } from '@astrojs/starlight/components';`;
}

export interface ButtonOptions {
  variant?: 'primary' | 'secondary' | 'minimal';
  icon?: AndroidIcon;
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

/** A Starlight Card. The title is plain text; the body is Markdown (already escaped). */
export function card(title: string, body: string, icon?: AndroidIcon): string {
  const iconAttr = icon ? ` icon="${icon}"` : '';
  const open = `<Card title=${jsxString(escapeHtml(title))}${iconAttr}>`;
  return body.trim() === '' ? `${open}</Card>` : `${open}\n\n${body}\n\n</Card>`;
}

/** A Starlight LinkCard. Title and description are plain text. */
export function linkCard(title: string, href: string, description?: string): string {
  const attrs = [`title=${jsxString(escapeHtml(title))}`, `href=${jsxString(href)}`];
  if (description) attrs.push(`description=${jsxString(escapeHtml(description))}`);
  return `<LinkCard ${attrs.join(' ')} />`;
}

/** A Starlight Badge. The text is plain text. */
export function badge(text: string, variant?: 'note' | 'tip' | 'caution' | 'danger' | 'success' | 'default'): string {
  const variantAttr = variant ? ` variant="${variant}"` : '';
  return `<Badge text=${jsxString(text)}${variantAttr} />`;
}

/** A Starlight Steps list. Each item is Markdown (already escaped). */
export function steps(items: string[]): string {
  const list = items.map((item, index) => `${index + 1}. ${item.split('\n').join('\n   ')}`).join('\n');
  return `<Steps>\n\n${list}\n\n</Steps>`;
}

/** A screenshot as a figure with alt text and an optional caption. */
export function figure(src: string, alt: string, caption?: string): string {
  const lines = [
    '<figure>',
    `<img src=${jsxString(src)} alt=${jsxString(alt)} loading="lazy" decoding="async" />`,
    ...(caption ? [`<figcaption>${jsxString(caption)}</figcaption>`] : []),
    '</figure>',
  ];
  return lines.join('\n');
}

/** A fenced code block whose fence is longer than any backtick run inside. */
export function codeBlock(code: string, lang = 'sh'): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map(run => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${lang}\n${code}\n${fence}`;
}

/** Inline code for simple identifiers such as package names. Falls back to escaped text. */
export function inlineCode(text: string): string {
  return /^[\w.:-]+$/.test(text) ? `\`${text}\`` : escapeMd(text);
}

/** The first "## " heading of a changelog body, with Markdown links reduced to their text. */
export function latestRelease(changelogBody: string): string | undefined {
  const match = /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(changelogBody);
  const text = match?.[1]?.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return text === undefined || text === '' ? undefined : text;
}
