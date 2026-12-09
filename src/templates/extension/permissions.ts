/**
 * Plain explanations of what each WebExtension permission allows.
 * This is the browser's meaning of the permission. Why a project needs it comes
 * from legal.permissions or details.permissionReasons, never from this table.
 */

const KNOWN: Record<string, string> = {
  activeTab: 'Access the current tab, only after you click the extension.',
  alarms: 'Run tasks on a schedule.',
  background: 'Keep running after the browser window closes.',
  bookmarks: 'Read and change your bookmarks.',
  browsingData: 'Clear browsing data such as history and cache.',
  clipboardRead: 'Read what you copied to the clipboard.',
  clipboardWrite: 'Put text on the clipboard.',
  commands: 'Add keyboard shortcuts.',
  contextMenus: 'Add items to the right-click menu.',
  cookies: 'Read and change cookies on sites it can access.',
  debugger: 'Attach the browser debugger to tabs.',
  declarativeNetRequest: 'Block or change network requests with fixed rules, without reading the page.',
  declarativeNetRequestFeedback: 'See which of its network rules matched.',
  declarativeNetRequestWithHostAccess: 'Block or change network requests on sites it can access.',
  downloads: 'Start and manage downloads.',
  favicon: 'Show the icons of websites.',
  geolocation: 'Use your location.',
  history: 'Read and change your browsing history.',
  identity: 'Sign you in to an account through the browser.',
  idle: 'Notice when the computer is idle or locked.',
  management: 'See and manage your other extensions.',
  menus: 'Add items to the right-click menu.',
  nativeMessaging: 'Talk to a program installed on your computer.',
  notifications: 'Show notifications.',
  offscreen: 'Open a hidden page for tasks such as audio or clipboard access.',
  pageCapture: 'Save web pages as files.',
  privacy: 'Change browser privacy settings.',
  proxy: 'Change the browser proxy settings.',
  scripting: 'Run scripts in pages it can access.',
  search: 'Search with your default search engine.',
  sessions: 'Read and restore recently closed tabs and windows.',
  sidePanel: 'Show a side panel next to the page.',
  storage: 'Save data in the browser storage for this extension.',
  tabGroups: 'Read and change tab groups.',
  tabs: 'See the address and title of your tabs.',
  topSites: 'Read your most visited sites.',
  tts: 'Read text aloud.',
  unlimitedStorage: 'Store more data than the default limit.',
  webNavigation: 'See when pages start and finish loading.',
  webRequest: 'See network requests on sites it can access.',
  webRequestBlocking: 'Block or change network requests on sites it can access.',
};

/** What a permission lets the extension do, in plain words. */
export function explainPermission(name: string): string {
  return KNOWN[name] ?? 'See the browser documentation for this permission.';
}

/** What a host match pattern lets the extension do, in plain words. */
export function explainHost(pattern: string): string {
  if (['<all_urls>', '*://*/*', 'http://*/*', 'https://*/*'].includes(pattern)) {
    return 'Read and change data on all websites.';
  }
  const match = /^[^:]+:\/\/([^/]*)/.exec(pattern);
  const host = match?.[1] ?? '';
  if (host === '' || host === '*') return 'Read and change data on the sites that match this pattern.';
  if (host.startsWith('*.')) return `Read and change data on ${host.slice(2)} and its subdomains.`;
  return `Read and change data on ${host}.`;
}

/** Explain a content script match pattern. */
export function explainMatch(pattern: string): string {
  return explainHost(pattern).replace('Read and change data on', 'Runs on');
}
