import type { ProjectConfig, SiteInfo } from '../config/types.ts';

/** A file to copy into the site's public folder. */
export interface PageAsset {
  /** Absolute source path on disk. */
  from: string;
  /** Destination inside public/, starting with "<project slug>/". */
  to: string;
}

/** One page in a project's page set. */
export interface PageSpec {
  /**
   * Path inside the project folder, for example "install" or "docs/usage".
   * Use "" for the project home page. Lowercase letters, digits, "-" and "/".
   */
  slug: string;
  title: string;
  description?: string;
  /** Page body. Do not repeat the title as an H1; Starlight renders it. */
  body: string;
  /** "md" by default. Use "mdx" only when the body imports components. */
  format?: 'md' | 'mdx';
  /** Sidebar order. Lower comes first. */
  order?: number;
  /** Sidebar label when it should differ from the title. */
  label?: string;
  /** Extra Starlight frontmatter fields. */
  frontmatter?: Record<string, unknown>;
  assets?: PageAsset[];
  /**
   * Absolute path of the repo file the page text comes from. Used for the
   * "Edit page" link and the "Last updated" date. Default: the site config.
   */
  sourceFile?: string;
}

export interface TemplateContext {
  site: SiteInfo;
  project: ProjectConfig;
  /** Absolute path of the target repo. */
  repoRoot: string;
  /** Absolute path of the project folder: repoRoot plus project.path. */
  projectRoot: string;
}

/** Each src/templates/<type>/index.ts exports `pages` with this signature. */
export type TemplateFn = (ctx: TemplateContext) => PageSpec[] | Promise<PageSpec[]>;
