/**
 * Base path helpers. A site can be served under a sub path, for example
 * https://oriz.in/userscripts/. Every root-relative link the generator writes
 * goes through withBase, so links and assets keep working under that path.
 */

/** "" for the site root, else "/a/b" with no trailing slash. */
export function normalizeBase(base: string | undefined): string {
  if (base === undefined) return '';
  const trimmed = base.replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? '' : `/${trimmed}`;
}

/** A root-relative path with the base in front. The path must start with "/". */
export function withBase(base: string | undefined, path: string): string {
  if (!path.startsWith('/')) throw new Error(`withBase needs a root-relative path: ${path}`);
  return `${normalizeBase(base)}${path}`;
}
