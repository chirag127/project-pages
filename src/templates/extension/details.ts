/**
 * project.details for browser extensions. Every field is optional; unknown fields
 * are rejected so typos fail the build instead of being ignored.
 *
 *   {
 *     "features": ["Text", { "title": "T", "description": "D" }],
 *     "manifest": "src/manifest.json",       // project-relative; default: first found of
 *                                            // manifest.json, src/, public/, static/, extension/
 *     "manualInstall": true,                 // show "from source" install tabs;
 *                                            // default: true only when there are no store links
 *     "sourceFolder": "dist",                // folder to load unpacked; default: the manifest folder
 *     "permissionReasons": { "tabs": "Why" } // used when legal.permissions has no reason
 *   }
 */
import type { ProjectConfig } from '../../config/types.ts';

export interface ExtensionFeature {
  title: string;
  description?: string;
}

export interface ExtensionDetails {
  features: ExtensionFeature[];
  manifest?: string;
  manualInstall?: boolean;
  sourceFolder?: string;
  permissionReasons: Record<string, string>;
}

const KEYS = ['features', 'manifest', 'manualInstall', 'sourceFolder', 'permissionReasons'] as const;

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read and check project.details. Throws with the project slug and field name on bad input. */
export function readExtensionDetails(project: ProjectConfig): ExtensionDetails {
  const fail = (message: string): never => {
    throw new Error(`${project.slug}: details.${message}`);
  };
  const raw = project.details ?? {};
  for (const key of Object.keys(raw)) {
    if (!(KEYS as readonly string[]).includes(key)) {
      fail(`${key} is not a known field for extensions. Known fields: ${KEYS.join(', ')}`);
    }
  }

  const features: ExtensionFeature[] = [];
  if (raw.features !== undefined) {
    if (!Array.isArray(raw.features)) fail('features must be a list');
    (raw.features as unknown[]).forEach((item, index) => {
      if (isText(item)) {
        features.push({ title: item });
      } else if (isRecord(item) && isText(item.title)) {
        if (item.description !== undefined && !isText(item.description)) {
          fail(`features[${index}].description must be text`);
        }
        features.push({ title: item.title, description: item.description as string | undefined });
      } else {
        fail(`features[${index}] must be text or { "title", "description" }`);
      }
    });
  }

  if (raw.manifest !== undefined && !isText(raw.manifest)) fail('manifest must be a path');
  if (raw.manualInstall !== undefined && typeof raw.manualInstall !== 'boolean')
    fail('manualInstall must be true or false');
  if (raw.sourceFolder !== undefined && !isText(raw.sourceFolder)) fail('sourceFolder must be a path');

  const permissionReasons: Record<string, string> = {};
  if (raw.permissionReasons !== undefined) {
    if (!isRecord(raw.permissionReasons)) fail('permissionReasons must be an object of name to reason');
    for (const [name, reason] of Object.entries(raw.permissionReasons as Record<string, unknown>)) {
      if (!isText(reason)) fail(`permissionReasons.${name} must be text`);
      permissionReasons[name] = reason as string;
    }
  }

  return {
    features,
    manifest: raw.manifest as string | undefined,
    manualInstall: raw.manualInstall as boolean | undefined,
    sourceFolder: raw.sourceFolder as string | undefined,
    permissionReasons,
  };
}
