/**
 * Userscript managers shown on the install page. All are free.
 * Checked 2026-12-09 against each project's own site.
 */

export interface Manager {
  name: string;
  url: string;
  browsers: string;
  /** Plain note shown under the browsers line. */
  note?: string;
  /** True when the manager supports only the async GM.* API (Greasemonkey 4). */
  asyncApiOnly?: boolean;
}

export const MANAGERS: Manager[] = [
  {
    name: 'Violentmonkey',
    url: 'https://violentmonkey.github.io/',
    browsers: 'Chrome, Edge, Firefox and other Chromium browsers.',
    note: 'Free and open source.',
  },
  {
    name: 'Tampermonkey',
    url: 'https://www.tampermonkey.net/',
    browsers: 'Chrome, Edge, Firefox, Safari and Opera.',
    note: 'Free to use. The most widely used manager.',
  },
  {
    name: 'Greasemonkey',
    url: 'https://addons.mozilla.org/firefox/addon/greasemonkey/',
    browsers: 'Firefox only.',
    note: 'Free and open source.',
    asyncApiOnly: true,
  },
  {
    name: 'Userscripts',
    url: 'https://github.com/quoid/userscripts',
    browsers: 'Safari on Mac, iPhone and iPad.',
    note: 'Free and open source.',
  },
];
