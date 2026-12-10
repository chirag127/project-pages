/**
 * Types for site.config.json. They mirror schema/site.config.schema.json.
 * Change both files together.
 */

export const PROJECT_TYPES = [
  'extension',
  'userscript',
  'cli',
  'library',
  'plugin',
  'webapp',
  'android',
  'data',
] as const;

export type ProjectType = (typeof PROJECT_TYPES)[number];

/** Plain labels for each type, shown on the home page and in the sidebar. */
export const TYPE_LABELS: Record<ProjectType, string> = {
  extension: 'Browser extension',
  userscript: 'Userscript',
  cli: 'CLI tool',
  library: 'Library',
  plugin: 'Agent plugin',
  webapp: 'Web app',
  android: 'Android app',
  data: 'Filter list or data',
};

/** Plural group labels for the sidebar. */
export const TYPE_GROUP_LABELS: Record<ProjectType, string> = {
  extension: 'Browser extensions',
  userscript: 'Userscripts',
  cli: 'CLI tools',
  library: 'Libraries',
  plugin: 'Agent plugins',
  webapp: 'Web apps',
  android: 'Android apps',
  data: 'Filter lists and data',
};

export const NEEDS_REVIEW = 'needs review';
export type NeedsReview = typeof NEEDS_REVIEW;

/** A legal field that is either filled from the real code or marked "needs review". */
export type Reviewable<T> = T | NeedsReview;

export interface CollectedItem {
  data: string;
  purpose: string;
}

export interface StoredItem {
  data: string;
  location: string;
}

export interface SentItem {
  data: string;
  recipient: string;
  purpose: string;
}

export interface PermissionItem {
  name: string;
  reason: string;
}

/** Facts for the privacy policy and terms. An empty list means "none". */
export interface LegalData {
  /** YYYY-MM-DD, shown as written. */
  lastUpdated: string;
  /** Defaults to the repo's GitHub issues URL. */
  contact?: string;
  dataCollected: Reviewable<CollectedItem[]>;
  dataStored: Reviewable<StoredItem[]>;
  dataSent: Reviewable<SentItem[]>;
  retention: Reviewable<string>;
  permissions: Reviewable<PermissionItem[]>;
  notes?: string;
}

export interface StoreLink {
  store: string;
  label: string;
  url: string;
}

export interface InstallCommand {
  label?: string;
  command: string;
}

export interface InstallInfo {
  commands?: InstallCommand[];
  url?: string;
  notes?: string;
}

export interface Screenshot {
  /** Repo-relative image path, or an https URL. */
  src: string;
  alt: string;
  caption?: string;
}

export interface ProjectConfig {
  slug: string;
  name: string;
  type: ProjectType;
  repoUrl: string;
  summary: string;
  /** Project folder inside an umbrella repo, relative to the repo root. */
  path?: string;
  homepage?: string;
  license?: string;
  storeLinks?: StoreLink[];
  install?: InstallInfo;
  screenshots?: Screenshot[];
  /** Repo-relative path. */
  changelogFile?: string;
  /** Repo-relative folder of Markdown docs. */
  docsDir?: string;
  legal?: LegalData;
  /** Type-specific data. Each template documents its own shape. */
  details?: Record<string, unknown>;
}

export interface SiteInfo {
  title: string;
  description: string;
  url?: string;
  repoUrl?: string;
  /** Path the site is served under, for example "/userscripts". Default: the site root. */
  base?: string;
  /** Repo-relative folder of news posts for starlight-blog. */
  newsDir?: string;
}

export interface SiteConfig {
  $schema?: string;
  site: SiteInfo;
  projects: ProjectConfig[];
}

export function isNeedsReview(value: unknown): value is NeedsReview {
  return value === NEEDS_REVIEW;
}
