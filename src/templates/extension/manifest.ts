/**
 * Reads a WebExtension manifest.json (Manifest V2 or V3) from the project folder,
 * so the permissions page and version badge match the real code.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { resolveInRepo } from '../shared.ts';
import type { TemplateContext } from '../types.ts';

export interface ManifestInfo {
  /** Project-relative path with forward slashes. */
  path: string;
  /** Project-relative folder of the manifest, "" for the project root. */
  folder: string;
  manifestVersion?: number;
  version?: string;
  permissions: string[];
  optionalPermissions: string[];
  hostPermissions: string[];
  optionalHostPermissions: string[];
  contentScriptMatches: string[];
  /** True when the manifest has Firefox (gecko) settings. */
  gecko: boolean;
}

const CANDIDATES = [
  'manifest.json',
  'src/manifest.json',
  'public/manifest.json',
  'static/manifest.json',
  'extension/manifest.json',
];

/** Host match patterns, as opposed to API permission names. */
export function isHostPattern(value: string): boolean {
  return value === '<all_urls>' || value.includes('://');
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function parse(ctx: TemplateContext, rel: string): Record<string, unknown> | undefined {
  const file = resolveInRepo(ctx.projectRoot, rel);
  if (!existsSync(file)) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${ctx.project.slug}: ${rel} is not valid JSON: ${(error as Error).message}`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error(`${ctx.project.slug}: ${rel} must hold a JSON object`);
  }
  return data as Record<string, unknown>;
}

/**
 * Find and read the manifest. An explicit path must exist and be an extension
 * manifest. Default paths are skipped when missing or when they are not extension
 * manifests (for example a web app manifest in public/).
 */
export function readManifest(ctx: TemplateContext, explicit: string | undefined): ManifestInfo | undefined {
  let rel: string | undefined;
  let data: Record<string, unknown> | undefined;
  if (explicit) {
    data = parse(ctx, explicit);
    if (!data) throw new Error(`${ctx.project.slug}: details.manifest not found: ${explicit}`);
    if (typeof data.manifest_version !== 'number') {
      throw new Error(`${ctx.project.slug}: ${explicit} has no manifest_version; it is not an extension manifest`);
    }
    rel = explicit;
  } else {
    for (const candidate of CANDIDATES) {
      const found = parse(ctx, candidate);
      if (found && typeof found.manifest_version === 'number') {
        rel = candidate;
        data = found;
        break;
      }
    }
  }
  if (!data || !rel) return undefined;

  const manifestVersion = data.manifest_version as number;
  const permissions = strings(data.permissions);
  const optional = strings(data.optional_permissions);
  // Manifest V2 lists host patterns inside permissions and optional_permissions.
  const hostPermissions = [...strings(data.host_permissions), ...permissions.filter(isHostPattern)];
  const optionalHostPermissions = [...strings(data.optional_host_permissions), ...optional.filter(isHostPattern)];
  const scripts = Array.isArray(data.content_scripts) ? data.content_scripts : [];
  const matches = scripts.flatMap(entry =>
    typeof entry === 'object' && entry !== null ? strings((entry as Record<string, unknown>).matches) : [],
  );
  const gecko = [data.browser_specific_settings, data.applications].some(
    value => typeof value === 'object' && value !== null && 'gecko' in value,
  );
  const path = relative(ctx.projectRoot, resolveInRepo(ctx.projectRoot, rel)).replace(/\\/g, '/');
  const folder = dirname(path) === '.' ? '' : dirname(path);

  return {
    path,
    folder,
    manifestVersion,
    version: typeof data.version === 'string' ? data.version : undefined,
    permissions: unique(permissions.filter(item => !isHostPattern(item))),
    optionalPermissions: unique(optional.filter(item => !isHostPattern(item))),
    hostPermissions: unique(hostPermissions),
    optionalHostPermissions: unique(optionalHostPermissions),
    contentScriptMatches: unique(matches),
    gecko,
  };
}
