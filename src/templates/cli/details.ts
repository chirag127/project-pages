/**
 * Type-specific data for CLI tools: project.details, checked at build time,
 * plus facts read from the project's package.json when it has one.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TemplateContext } from '../types.ts';

export interface CliOption {
  /** For example "--json" or "-o, --out <dir>". */
  flag: string;
  description: string;
}

export interface CliExample {
  command: string;
  description?: string;
}

export interface CliCommand {
  /** Subcommand name, for example "scan". */
  name: string;
  summary: string;
  /** Usage line. Defaults to "<bin> <name>" when the binary name is known. */
  usage?: string;
  options: CliOption[];
  examples: CliExample[];
}

export interface CliFeature {
  title: string;
  description?: string;
}

export interface CliDetails {
  /** Binary name. From details.bin, else the first package.json "bin" entry. */
  bin?: string;
  /** Every binary the package adds (package.json "bin"), or [bin]. */
  bins: string[];
  /** A command that proves the install worked, for example "repo-sweep --version". */
  checkCommand?: string;
  features: CliFeature[];
  /** From details.requirements, else "Node.js <engines.node>" from package.json. */
  requirements: string[];
  commands: CliCommand[];
  globalOptions: CliOption[];
}

type Obj = Record<string, unknown>;

const DETAIL_KEYS = ['bin', 'checkCommand', 'features', 'requirements', 'commands', 'globalOptions'] as const;
const BIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function fail(where: string, message: string): never {
  throw new Error(`${where} ${message}`);
}

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function obj(value: unknown, where: string, keys: readonly string[]): Obj {
  if (!isObj(value)) fail(where, 'must be an object');
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) fail(`${where}.${key}`, `is not a known field. Known fields: ${keys.join(', ')}`);
  }
  return value;
}

function str(value: unknown, where: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(where, 'must be a non-empty string');
  return value;
}

function optStr(value: unknown, where: string): string | undefined {
  return value === undefined ? undefined : str(value, where);
}

function list<T>(value: unknown, where: string, item: (entry: unknown, at: string) => T): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(where, 'must be a list');
  return value.map((entry, index) => item(entry, `${where}[${index}]`));
}

function option(value: unknown, where: string): CliOption {
  const o = obj(value, where, ['flag', 'description']);
  return { flag: str(o.flag, `${where}.flag`), description: str(o.description, `${where}.description`) };
}

function example(value: unknown, where: string): CliExample {
  const o = obj(value, where, ['command', 'description']);
  const description = optStr(o.description, `${where}.description`);
  return { command: str(o.command, `${where}.command`), ...(description ? { description } : {}) };
}

function command(value: unknown, where: string): CliCommand {
  const o = obj(value, where, ['name', 'summary', 'usage', 'options', 'examples']);
  const usage = optStr(o.usage, `${where}.usage`);
  return {
    name: str(o.name, `${where}.name`),
    summary: str(o.summary, `${where}.summary`),
    ...(usage ? { usage } : {}),
    options: list(o.options, `${where}.options`, option),
    examples: list(o.examples, `${where}.examples`, example),
  };
}

function feature(value: unknown, where: string): CliFeature {
  if (typeof value === 'string') return { title: str(value, where) };
  const o = obj(value, where, ['title', 'description']);
  const description = optStr(o.description, `${where}.description`);
  return { title: str(o.title, `${where}.title`), ...(description ? { description } : {}) };
}

export interface PackageFacts {
  bins: string[];
  node?: string;
}

/** Read "bin" and "engines.node" from <projectRoot>/package.json. Undefined when there is no such file. */
export function readPackageFacts(projectRoot: string): PackageFacts | undefined {
  const file = join(projectRoot, 'package.json');
  if (!existsSync(file)) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${(error as Error).message}`);
  }
  if (!isObj(data)) return { bins: [] };
  const bins: string[] = [];
  if (typeof data.bin === 'string' && typeof data.name === 'string') {
    bins.push(data.name.replace(/^@[^/]+\//, ''));
  } else if (isObj(data.bin)) {
    bins.push(...Object.keys(data.bin));
  }
  const node = isObj(data.engines) && typeof data.engines.node === 'string' ? data.engines.node : undefined;
  return { bins, ...(node ? { node } : {}) };
}

/** Parse and check project.details for a CLI project. Throws with the field path on bad data. */
export function readCliDetails(ctx: TemplateContext): CliDetails {
  const where = `${ctx.project.slug}: details`;
  const raw = obj(ctx.project.details ?? {}, where, DETAIL_KEYS);
  const pkg = readPackageFacts(ctx.projectRoot);

  const explicitBin = optStr(raw.bin, `${where}.bin`);
  if (explicitBin !== undefined && !BIN_NAME.test(explicitBin)) {
    fail(`${where}.bin`, 'must be a single command name with no spaces');
  }
  const bins = pkg?.bins ?? [];
  const bin = explicitBin ?? bins[0];
  const allBins = bin && !bins.includes(bin) ? [bin, ...bins] : bins;

  const commands = list(raw.commands, `${where}.commands`, command);
  const seen = new Set<string>();
  for (const [index, entry] of commands.entries()) {
    if (seen.has(entry.name)) fail(`${where}.commands[${index}].name`, `"${entry.name}" is listed twice`);
    seen.add(entry.name);
  }

  let requirements = list(raw.requirements, `${where}.requirements`, str);
  if (raw.requirements === undefined && pkg?.node) requirements = [`Node.js ${pkg.node}`];

  const checkCommand = optStr(raw.checkCommand, `${where}.checkCommand`);
  return {
    ...(bin ? { bin } : {}),
    bins: allBins,
    ...(checkCommand ? { checkCommand } : {}),
    features: list(raw.features, `${where}.features`, feature),
    requirements,
    commands,
    globalOptions: list(raw.globalOptions, `${where}.globalOptions`, option),
  };
}

/** Usage line for a command: its own usage, else "<bin> <name>", else undefined. */
export function usageOf(entry: CliCommand, bin: string | undefined): string | undefined {
  if (entry.usage) return entry.usage;
  if (!bin) return undefined;
  return entry.name === bin || entry.name.startsWith(`${bin} `) ? entry.name : `${bin} ${entry.name}`;
}
