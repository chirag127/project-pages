/**
 * Reads the metadata block of a userscript file:
 *
 *   // ==UserScript==
 *   // @name   Plain Reader
 *   // @match  *://example.com/*
 *   // ==/UserScript==
 *
 * Only the keys the page set needs are kept. Localized keys such as
 * "@name:de" are ignored.
 */

export interface UserscriptMeta {
  name?: string;
  version?: string;
  description?: string;
  matches: string[];
  includes: string[];
  excludes: string[];
  grants: string[];
  connects: string[];
  downloadUrl?: string;
  installUrl?: string;
  updateUrl?: string;
}

const START = /^\s*\/\/\s*==UserScript==\s*$/;
const END = /^\s*\/\/\s*==\/UserScript==\s*$/;
const ENTRY = /^\s*\/\/\s*@([A-Za-z][\w.-]*)(?:\s+(.*?))?\s*$/;

/** Parse the metadata block. Returns undefined when the file has none. */
export function parseMetadata(source: string): UserscriptMeta | undefined {
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex(line => START.test(line));
  if (start === -1) return undefined;
  const meta: UserscriptMeta = { matches: [], includes: [], excludes: [], grants: [], connects: [] };
  let closed = false;
  for (const line of lines.slice(start + 1)) {
    if (END.test(line)) {
      closed = true;
      break;
    }
    const match = ENTRY.exec(line);
    if (!match) continue;
    const key = match[1] ?? '';
    const value = (match[2] ?? '').trim();
    if (value === '') continue;
    switch (key) {
      case 'name':
        meta.name ??= value;
        break;
      case 'version':
        meta.version ??= value;
        break;
      case 'description':
        meta.description ??= value;
        break;
      case 'match':
        meta.matches.push(value);
        break;
      case 'include':
        meta.includes.push(value);
        break;
      case 'exclude':
      case 'exclude-match':
        meta.excludes.push(value);
        break;
      case 'grant':
        meta.grants.push(value);
        break;
      case 'connect':
        meta.connects.push(value);
        break;
      case 'downloadURL':
        meta.downloadUrl ??= value;
        break;
      case 'installURL':
        meta.installUrl ??= value;
        break;
      case 'updateURL':
        meta.updateUrl ??= value;
        break;
    }
  }
  return closed ? meta : undefined;
}

/** "GM.getValue" and "GM_getValue" are the same permission. */
export function normalizeGrant(grant: string): string {
  return grant.startsWith('GM.') ? `GM_${grant.slice(3)}` : grant;
}

const GRANT_REASONS: Record<string, string> = {
  none: 'Runs with no special permissions, like a normal script on the page.',
  unsafeWindow: "Reads the page's own JavaScript objects.",
  GM_addStyle: 'Adds styles to the page.',
  GM_addElement: 'Adds elements such as styles or scripts to the page.',
  GM_getValue: "Reads its saved settings from the userscript manager's storage.",
  GM_setValue: "Saves its settings in the userscript manager's storage.",
  GM_deleteValue: "Deletes its saved settings from the userscript manager's storage.",
  GM_listValues: "Lists its saved settings in the userscript manager's storage.",
  GM_xmlhttpRequest: 'Sends network requests to other sites. Those sites are listed below.',
  GM_download: 'Downloads files to your computer.',
  GM_setClipboard: 'Copies text to your clipboard.',
  GM_notification: 'Shows desktop notifications.',
  GM_openInTab: 'Opens new tabs.',
  GM_registerMenuCommand: 'Adds a command to the userscript manager menu.',
  GM_unregisterMenuCommand: 'Removes a command it added to the userscript manager menu.',
  GM_getResourceText: 'Reads files bundled with the script.',
  GM_getResourceURL: 'Reads files bundled with the script.',
  GM_info: 'Reads its own name and version.',
  'window.close': 'Closes tabs it opened.',
  'window.focus': 'Brings its own tab to the front.',
  'window.onurlchange': 'Notices when the page address changes.',
};

/** A plain reason for a known grant, or undefined. */
export function grantReason(grant: string): string | undefined {
  return GRANT_REASONS[normalizeGrant(grant)];
}

/**
 * Plain words for a match pattern such as "*://*.example.com/*".
 * Returns undefined when the pattern is not a match pattern.
 */
export function describeMatch(pattern: string): string | undefined {
  if (pattern === '<all_urls>') return 'Every site.';
  const match = /^(\*|https?|file):\/\/([^/]*)(\/.*)$/.exec(pattern);
  if (!match) return undefined;
  const host = match[2] ?? '';
  const path = match[3] ?? '/';
  let where: string;
  if (host === '*') where = 'every site';
  else if (host.startsWith('*.')) where = `${host.slice(2)} and its subdomains`;
  else where = host;
  const pages = path === '/*' ? 'All pages' : path === '/' ? 'The start page' : `Pages matching ${path}`;
  return `${pages} on ${where}.`;
}
