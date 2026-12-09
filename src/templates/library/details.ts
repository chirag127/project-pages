/**
 * The library template's `project.details` shape, its validation, and the
 * package.json reader. Every field is optional.
 *
 * details = {
 *   packageName?: string        Import and install name. Default: package.json "name".
 *   language?: string           Code fence language for snippets. Default: "ts".
 *   features?: (string | { title: string, summary?: string })[]
 *   quickStart?: string         A short code sample for the home page.
 *   requirements?: string[]     Default: package.json "engines", for example "Node.js >=24".
 *   api?: ApiEntry[]            Structured API reference (see ApiEntry).
 *   apiFile?: string            Repo-relative Markdown file with the API reference. Not with `api`.
 *   examples?: { title: string, summary?: string, code?: string, file?: string, lang?: string }[]
 *                               Each example needs `code` or a repo-relative `file`.
 *   examplesDir?: string        Repo-relative folder of example code files, one section per file.
 *   manifest?: string | false   Repo-relative package.json path, or false to read none.
 *                               Default: package.json in the project folder, when it exists.
 * }
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRepoRelativePath } from '../../config/load.ts';
import { resolveInRepo } from '../shared.ts';
import type { TemplateContext } from '../types.ts';

export interface ApiParam {
  name: string;
  type?: string;
  summary: string;
}

export interface ApiEntry {
  name: string;
  summary: string;
  /** Free text, for example function, class, type, constant. */
  kind?: string;
  /** Entries with the same group are listed under one heading. */
  group?: string;
  signature?: string;
  params?: ApiParam[];
  returns?: string;
  throws?: string;
  /** Example code for this entry. */
  example?: string;
  since?: string;
  /** Why it is deprecated and what to use instead. */
  deprecated?: string;
}

export interface Feature {
  title: string;
  summary?: string;
}

export interface Example {
  title: string;
  summary?: string;
  code?: string;
  file?: string;
  lang?: string;
}

export interface LibraryDetails {
  packageName?: string;
  language?: string;
  features?: Feature[];
  quickStart?: string;
  requirements?: string[];
  api?: ApiEntry[];
  apiFile?: string;
  examples?: Example[];
  examplesDir?: string;
  manifest?: string | false;
}

/** The package.json fields this template uses. */
export interface PackageManifest {
  /** Absolute path of the file that was read. */
  file: string;
  name?: string;
  version?: string;
  license?: string;
  private?: boolean;
  types?: string;
  main?: string;
  module?: string;
  exports?: unknown;
  engines: Record<string, string>;
}

const DETAIL_KEYS = [
  'packageName',
  'language',
  'features',
  'quickStart',
  'requirements',
  'api',
  'apiFile',
  'examples',
  'examplesDir',
  'manifest',
];
const API_KEYS = [
  'name',
  'summary',
  'kind',
  'group',
  'signature',
  'params',
  'returns',
  'throws',
  'example',
  'since',
  'deprecated',
];
const PARAM_KEYS = ['name', 'type', 'summary'];
const FEATURE_KEYS = ['title', 'summary'];
const EXAMPLE_KEYS = ['title', 'summary', 'code', 'file', 'lang'];
const LANGUAGE = /^[a-z0-9+#-]+$/i;

type Obj = Record<string, unknown>;

function isRecord(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

class Reader {
  readonly slug: string;

  constructor(slug: string) {
    this.slug = slug;
  }

  fail(where: string, message: string): never {
    throw new Error(`${this.slug}: details.${where} ${message}`);
  }

  record(value: unknown, where: string, allowed: string[]): Obj {
    if (!isRecord(value)) this.fail(where, 'must be an object');
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) this.fail(`${where}.${key}`, 'is not a known field of the library template');
    }
    return value;
  }

  optString(obj: Obj, key: string, where: string): string | undefined {
    const value = obj[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || value.trim() === '') this.fail(`${where}${key}`, 'must be a non-empty string');
    return value;
  }

  string(obj: Obj, key: string, where: string): string {
    const value = this.optString(obj, key, where);
    if (value === undefined) this.fail(`${where}${key}`, 'is required');
    return value;
  }

  optPath(obj: Obj, key: string, where: string): string | undefined {
    const value = this.optString(obj, key, where);
    if (value !== undefined && !isRepoRelativePath(value)) this.fail(`${where}${key}`, 'must be a repo-relative path');
    return value;
  }

  optLanguage(obj: Obj, key: string, where: string): string | undefined {
    const value = this.optString(obj, key, where);
    if (value !== undefined && !LANGUAGE.test(value)) this.fail(`${where}${key}`, 'must be a code language name');
    return value;
  }

  optArray(obj: Obj, key: string, where: string): unknown[] | undefined {
    const value = obj[key];
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) this.fail(`${where}${key}`, 'must be an array');
    return value;
  }
}

function parseParam(r: Reader, value: unknown, where: string): ApiParam {
  const obj = r.record(value, where, PARAM_KEYS);
  const prefix = `${where}.`;
  return {
    name: r.string(obj, 'name', prefix),
    type: r.optString(obj, 'type', prefix),
    summary: r.string(obj, 'summary', prefix),
  };
}

function parseApiEntry(r: Reader, value: unknown, where: string): ApiEntry {
  const obj = r.record(value, where, API_KEYS);
  const p = `${where}.`;
  return {
    name: r.string(obj, 'name', p),
    summary: r.string(obj, 'summary', p),
    kind: r.optString(obj, 'kind', p),
    group: r.optString(obj, 'group', p),
    signature: r.optString(obj, 'signature', p),
    params: r.optArray(obj, 'params', p)?.map((item, index) => parseParam(r, item, `${p}params[${index}]`)),
    returns: r.optString(obj, 'returns', p),
    throws: r.optString(obj, 'throws', p),
    example: r.optString(obj, 'example', p),
    since: r.optString(obj, 'since', p),
    deprecated: r.optString(obj, 'deprecated', p),
  };
}

function parseFeature(r: Reader, value: unknown, where: string): Feature {
  if (typeof value === 'string') {
    if (value.trim() === '') r.fail(where, 'must be a non-empty string');
    return { title: value };
  }
  const obj = r.record(value, where, FEATURE_KEYS);
  return { title: r.string(obj, 'title', `${where}.`), summary: r.optString(obj, 'summary', `${where}.`) };
}

function parseExample(r: Reader, value: unknown, where: string): Example {
  const obj = r.record(value, where, EXAMPLE_KEYS);
  const p = `${where}.`;
  const example: Example = {
    title: r.string(obj, 'title', p),
    summary: r.optString(obj, 'summary', p),
    code: r.optString(obj, 'code', p),
    file: r.optPath(obj, 'file', p),
    lang: r.optLanguage(obj, 'lang', p),
  };
  if ((example.code === undefined) === (example.file === undefined)) r.fail(where, 'needs exactly one of code or file');
  return example;
}

/** Validate project.details for a library. Throws with the field path on any problem. */
export function parseDetails(slug: string, raw: unknown): LibraryDetails {
  if (raw === undefined) return {};
  // Explicit type so TypeScript narrows after r.fail(), which returns never.
  const r: Reader = new Reader(slug);
  if (!isRecord(raw)) throw new Error(`${slug}: details must be an object`);
  for (const key of Object.keys(raw)) {
    if (!DETAIL_KEYS.includes(key)) r.fail(key, 'is not a known field of the library template');
  }
  let manifest: string | false | undefined;
  if (raw.manifest === false) manifest = false;
  else manifest = r.optPath(raw, 'manifest', '');
  const details: LibraryDetails = {
    packageName: r.optString(raw, 'packageName', ''),
    language: r.optLanguage(raw, 'language', ''),
    features: r.optArray(raw, 'features', '')?.map((item, index) => parseFeature(r, item, `features[${index}]`)),
    quickStart: r.optString(raw, 'quickStart', ''),
    requirements: r.optArray(raw, 'requirements', '')?.map((item, index): string => {
      if (typeof item !== 'string' || item.trim() === '') {
        r.fail(`requirements[${index}]`, 'must be a non-empty string');
      }
      return item;
    }),
    api: r.optArray(raw, 'api', '')?.map((item, index) => parseApiEntry(r, item, `api[${index}]`)),
    apiFile: r.optPath(raw, 'apiFile', ''),
    examples: r.optArray(raw, 'examples', '')?.map((item, index) => parseExample(r, item, `examples[${index}]`)),
    examplesDir: r.optPath(raw, 'examplesDir', ''),
    manifest,
  };
  if (details.api !== undefined && details.apiFile !== undefined) {
    r.fail('apiFile', 'cannot be used together with details.api; pick one');
  }
  return details;
}

function stringField(data: Obj, key: string): string | undefined {
  const value = data[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** Read package.json for the project. Undefined when there is none or details.manifest is false. */
export function readManifest(ctx: TemplateContext, details: LibraryDetails): PackageManifest | undefined {
  if (details.manifest === false) return undefined;
  let file: string;
  if (details.manifest !== undefined) {
    file = resolveInRepo(ctx.repoRoot, details.manifest);
    if (!existsSync(file)) throw new Error(`${ctx.project.slug}: details.manifest not found: ${details.manifest}`);
  } else {
    file = join(ctx.projectRoot, 'package.json');
    if (!existsSync(file)) return undefined;
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${ctx.project.slug}: cannot parse ${file}: ${(error as Error).message}`);
  }
  if (!isRecord(data)) throw new Error(`${ctx.project.slug}: ${file} must hold a JSON object`);
  const engines: Record<string, string> = {};
  if (isRecord(data.engines)) {
    for (const [name, range] of Object.entries(data.engines)) {
      if (typeof range === 'string' && range.trim() !== '') engines[name] = range;
    }
  }
  return {
    file,
    name: stringField(data, 'name'),
    version: stringField(data, 'version'),
    license: stringField(data, 'license'),
    private: data.private === true,
    types: stringField(data, 'types') ?? stringField(data, 'typings'),
    main: stringField(data, 'main'),
    module: stringField(data, 'module'),
    exports: data.exports,
    engines,
  };
}

export interface EntryPoint {
  /** Subpath from package.json exports, "." for the main entry. */
  subpath: string;
  /** Human-readable target, for example "import: ./dist/index.js; types: ./dist/index.d.ts". */
  target: string;
}

function describeTarget(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null) return 'not exported';
  if (Array.isArray(value)) return value.map(describeTarget).join(', ');
  if (isRecord(value)) {
    return Object.entries(value)
      .map(([condition, target]) => `${condition}: ${describeTarget(target)}`)
      .join('; ');
  }
  return String(value);
}

/** Entry points from package.json "exports", or "main"/"module" when there is no exports map. */
export function entryPoints(manifest: PackageManifest): EntryPoint[] {
  const exp = manifest.exports;
  if (typeof exp === 'string' || Array.isArray(exp)) return [{ subpath: '.', target: describeTarget(exp) }];
  if (isRecord(exp)) {
    const keys = Object.keys(exp);
    if (keys.length > 0 && keys.every(key => key.startsWith('.'))) {
      return keys.map(key => ({ subpath: key, target: describeTarget(exp[key]) }));
    }
    if (keys.length > 0) return [{ subpath: '.', target: describeTarget(exp) }];
  }
  const main = manifest.module ?? manifest.main;
  return main ? [{ subpath: '.', target: main }] : [];
}

/** Import specifier for a subpath, for example "pkg/utils" for "./utils". */
export function importSpecifier(packageName: string, subpath: string): string {
  return subpath === '.' ? packageName : `${packageName}${subpath.slice(1)}`;
}
