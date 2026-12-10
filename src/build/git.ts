/**
 * Small read-only Git helpers. They return undefined or an empty list when a
 * folder is not in a Git repo, so a site still builds from a plain folder.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';

const toplevels = new Map<string, string | undefined>();

function run(cwd: string, args: string[]): string | undefined {
  if (!existsSync(cwd)) return undefined;
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) return undefined;
  return result.stdout;
}

/** Compare two absolute paths. Windows paths are not case sensitive. */
export function samePath(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  const left = resolve(a);
  const right = resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** Top folder of the Git repo (or submodule) that holds dir. */
export function gitToplevel(dir: string): string | undefined {
  const key = resolve(dir);
  if (!toplevels.has(key)) {
    const out = run(key, ['rev-parse', '--show-toplevel'])?.trim();
    toplevels.set(key, out ? resolve(out) : undefined);
  }
  return toplevels.get(key);
}

/** True when dir is the top folder of its own Git repo or submodule. */
export function isRepoRoot(dir: string): boolean {
  return samePath(gitToplevel(dir), dir);
}

/** Full SHA of the commit checked out in the repo (or submodule) that holds dir. */
export function headCommit(dir: string): string | undefined {
  const out = run(resolve(dir), ['rev-parse', 'HEAD'])?.trim();
  return out && /^[0-9a-f]{40}$/.test(out) ? out : undefined;
}

/** Date of the last commit that touched a file or folder, as YYYY-MM-DD. */
export function lastCommitDate(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  const isDir = statSync(path).isDirectory();
  const cwd = isDir ? path : dirname(path);
  const out = run(cwd, ['log', '-1', '--format=%cs', '--', isDir ? '.' : basename(path)])?.trim();
  return out && /^\d{4}-\d{2}-\d{2}$/.test(out) ? out : undefined;
}

export interface GitTag {
  name: string;
  /** YYYY-MM-DD */
  date: string;
}

/** Tags of the repo at dir, newest first. */
export function gitTags(dir: string): GitTag[] {
  const out = run(dir, ['tag', '--sort=-creatordate', '--format=%(refname:short)%09%(creatordate:short)']);
  if (!out) return [];
  return out
    .split(/\r?\n/)
    .map(line => line.split('\t'))
    .filter(
      (parts): parts is [string, string] => parts.length === 2 && parts[0] !== '' && /^\d{4}-/.test(parts[1] ?? ''),
    )
    .map(([name, date]) => ({ name, date }));
}

/** Files Git tracks under dir, relative to dir, with forward slashes. */
export function trackedFiles(dir: string): string[] {
  const out = run(dir, ['ls-files', '-z']);
  if (!out) return [];
  return out.split('\0').filter(name => name !== '');
}

/** The repo that holds a file, and the file's path inside it with forward slashes. */
export function repoRelative(file: string): { top: string; path: string } | undefined {
  if (!existsSync(file)) return undefined;
  const top = gitToplevel(statSync(file).isDirectory() ? file : dirname(file));
  if (!top) return undefined;
  const path = relative(top, resolve(file)).replace(/\\/g, '/');
  if (path.startsWith('..')) return undefined;
  return { top, path };
}
