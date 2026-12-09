import { stringify } from 'yaml';

/** YAML frontmatter block for a Markdown page. */
export function frontmatter(data: Record<string, unknown>): string {
  return `---\n${stringify(data).trimEnd()}\n---\n\n`;
}

/**
 * Escape text from config files so it renders as plain text in Markdown and MDX.
 * Angle brackets become entities; other Markdown punctuation gets a backslash.
 */
export function escapeMd(text: string): string {
  return text.replace(/[\\`*_[\]<>#|{}]/g, char => {
    if (char === '<') return '&lt;';
    if (char === '>') return '&gt;';
    return `\\${char}`;
  });
}

/** A Markdown link whose label is escaped. The URL must already be valid. */
export function mdLink(label: string, url: string): string {
  return `[${escapeMd(label)}](${url.replace(/[()\s]/g, encodeURIComponent)})`;
}

/** A Markdown table. Cells are escaped. */
export function mdTable(headers: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.map(cell => escapeMd(cell)).join(' | ')} |`;
  return [line(headers), `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(line)].join('\n');
}

/** A Starlight aside. Kinds: note, tip, caution, danger. */
export function aside(kind: 'note' | 'tip' | 'caution' | 'danger', title: string, body: string) {
  return `:::${kind}[${escapeMd(title)}]\n${body}\n:::`;
}

/** Split leading YAML frontmatter from a Markdown file. */
export function splitFrontmatter(text: string): { data: string | undefined; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return { data: undefined, body: text };
  return { data: match[1], body: text.slice(match[0].length) };
}

/** Remove a leading "# Title" line. Returns the title and the rest. */
export function takeH1(body: string): { title: string | undefined; body: string } {
  const match = /^\s*#\s+(.+?)\s*#*\s*(\r?\n|$)/.exec(body);
  if (!match) return { title: undefined, body };
  return { title: match[1], body: body.slice(match[0].length).replace(/^\s*\n/, '') };
}
