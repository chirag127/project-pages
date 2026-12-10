/**
 * Split a README into its "## " sections. Headings inside fenced code blocks
 * are not section breaks.
 */

export interface ReadmeSection {
  /** Heading text as written, without the "## ". */
  heading: string;
  /** Markdown under the heading, up to the next "## " heading. */
  body: string;
}

export function splitSections(markdown: string): { intro: string; sections: ReadmeSection[] } {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const intro: string[] = [];
  const sections: { heading: string; lines: string[] }[] = [];
  let fence: { char: string; size: number } | undefined;

  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) {
        fence = { char: marker.charAt(0), size: marker.length };
      } else if (marker.charAt(0) === fence.char && marker.length >= fence.size && line.trim() === marker) {
        fence = undefined;
      }
    }
    const heading = fence || marker ? undefined : /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line)?.[1];
    if (heading !== undefined) {
      sections.push({ heading, lines: [] });
    } else {
      (sections.at(-1)?.lines ?? intro).push(line);
    }
  }

  return {
    intro: intro.join('\n').trim(),
    sections: sections.map(section => ({ heading: section.heading, body: section.lines.join('\n').trim() })),
  };
}

/** Heading text reduced to lowercase letters, digits and single spaces, for matching. */
export function normalizeHeading(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
