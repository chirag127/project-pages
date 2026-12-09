/**
 * project.details for Android apps, plus facts read from the app's own files
 * (AndroidManifest.xml and the Gradle build file).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolveInRepo } from '../shared.ts';
import type { TemplateContext } from '../types.ts';

export interface AndroidFeature {
  title: string;
  description?: string;
}

/** Shape of project.details for type 'android'. Every field is optional. */
export interface AndroidDetails {
  /** Manifest path relative to the project folder. Default: searched in common places. */
  manifest?: string;
  /** Gradle build file relative to the project folder. Default: searched in common places. */
  gradle?: string;
  packageName?: string;
  minSdk?: number;
  targetSdk?: number;
  version?: string;
  features?: (string | AndroidFeature)[];
}

/** What the template knows about the app. Fields are undefined when unknown. */
export interface AppFacts {
  packageName?: string;
  minSdk?: number;
  targetSdk?: number;
  version?: string;
  /** Project-relative manifest path that was read. */
  manifestPath?: string;
  /** Permissions declared in the manifest. Undefined when no manifest was found. */
  permissions?: string[];
  features: AndroidFeature[];
}

const DETAIL_KEYS = new Set(['manifest', 'gradle', 'packageName', 'minSdk', 'targetSdk', 'version', 'features']);
const MANIFEST_PATHS = ['app/src/main/AndroidManifest.xml', 'src/main/AndroidManifest.xml', 'AndroidManifest.xml'];
const GRADLE_PATHS = ['app/build.gradle.kts', 'app/build.gradle', 'build.gradle.kts', 'build.gradle'];

/** Validate project.details. Throws on unknown fields or wrong types. */
export function readAndroidDetails(slug: string, raw: Record<string, unknown> | undefined): AndroidDetails {
  if (raw === undefined) return {};
  const fail = (message: string): never => {
    throw new Error(`${slug}: details.${message}`);
  };
  for (const key of Object.keys(raw)) {
    if (!DETAIL_KEYS.has(key)) fail(`${key} is not a known field for an Android app`);
  }
  const details: AndroidDetails = {};
  for (const key of ['manifest', 'gradle', 'packageName', 'version'] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.trim() === '') fail(`${key} must be a non-empty string`);
    details[key] = value as string;
  }
  for (const key of ['minSdk', 'targetSdk'] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) fail(`${key} must be a positive integer`);
    details[key] = value as number;
  }
  if (raw.features !== undefined) {
    if (!Array.isArray(raw.features)) fail('features must be a list');
    details.features = (raw.features as unknown[]).map((item, index) => {
      if (typeof item === 'string' && item.trim() !== '') return item;
      if (typeof item === 'object' && item !== null) {
        const { title, description, ...rest } = item as Record<string, unknown>;
        const extra = Object.keys(rest);
        if (extra.length > 0) fail(`features[${index}].${extra[0]} is not a known field`);
        if (typeof title !== 'string' || title.trim() === '') fail(`features[${index}].title must be a string`);
        if (description !== undefined && typeof description !== 'string') {
          fail(`features[${index}].description must be a string`);
        }
        return description === undefined
          ? { title: title as string }
          : { title: title as string, description: description as string };
      }
      return fail(`features[${index}] must be a string or { title, description }`);
    });
  }
  return details;
}

export interface ManifestFacts {
  packageName?: string;
  minSdk?: number;
  targetSdk?: number;
  version?: string;
  permissions: string[];
}

function attribute(tag: string, name: string): string | undefined {
  const pattern = new RegExp(`\\b${name.replace(/[.:]/g, '\\$&')}\\s*=\\s*"([^"]*)"`);
  return pattern.exec(tag)?.[1];
}

function sdkNumber(value: string | undefined): number | undefined {
  return value !== undefined && /^\d+$/.test(value) ? Number(value) : undefined;
}

/** Permissions, package name and SDK levels declared in an AndroidManifest.xml. */
export function parseManifest(xml: string): ManifestFacts {
  const text = xml.replace(/<!--[\s\S]*?-->/g, '');
  const permissions: string[] = [];
  for (const match of text.matchAll(/<uses-permission(?:-sdk-23)?\b([^>]*)>/g)) {
    const tag = match[1] ?? '';
    const name = attribute(tag, 'android:name');
    if (!name || attribute(tag, 'tools:node') === 'remove') continue;
    if (!permissions.includes(name)) permissions.push(name);
  }
  const manifestTag = /<manifest\b([^>]*)>/.exec(text)?.[1] ?? '';
  const sdkTag = /<uses-sdk\b([^>]*)>/.exec(text)?.[1] ?? '';
  const version = attribute(manifestTag, 'android:versionName');
  return {
    packageName: attribute(manifestTag, 'package'),
    minSdk: sdkNumber(attribute(sdkTag, 'android:minSdkVersion')),
    targetSdk: sdkNumber(attribute(sdkTag, 'android:targetSdkVersion')),
    version: version && !version.startsWith('@') ? version : undefined,
    permissions,
  };
}

export interface GradleFacts {
  packageName?: string;
  minSdk?: number;
  targetSdk?: number;
  version?: string;
}

/** Literal values from a Gradle build file (Groovy or Kotlin DSL). Computed values are skipped. */
export function parseGradle(source: string): GradleFacts {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const quoted = (key: string) => new RegExp(`\\b${key}\\s*[=(]?\\s*["']([^"'$]+)["']`).exec(text)?.[1];
  const number = (key: string) => sdkNumber(new RegExp(`\\b${key}(?:Version)?\\s*[=(]?\\s*(\\d+)\\b`).exec(text)?.[1]);
  return {
    packageName: quoted('applicationId'),
    minSdk: number('minSdk'),
    targetSdk: number('targetSdk'),
    version: quoted('versionName'),
  };
}

function readOptional(
  ctx: TemplateContext,
  explicit: string | undefined,
  defaults: string[],
  field: string,
): { path: string; text: string } | undefined {
  if (explicit !== undefined) {
    const absolute = resolveInRepo(ctx.projectRoot, explicit);
    if (!existsSync(absolute)) throw new Error(`${ctx.project.slug}: details.${field} not found: ${explicit}`);
    return { path: explicit, text: readFileSync(absolute, 'utf8') };
  }
  for (const path of defaults) {
    const absolute = resolveInRepo(ctx.projectRoot, path);
    if (existsSync(absolute)) return { path, text: readFileSync(absolute, 'utf8') };
  }
  return undefined;
}

/** Combine details, the Gradle file and the manifest. Details win, then Gradle, then the manifest. */
export function readAppFacts(ctx: TemplateContext, details: AndroidDetails): AppFacts {
  const manifestFile = readOptional(ctx, details.manifest, MANIFEST_PATHS, 'manifest');
  const gradleFile = readOptional(ctx, details.gradle, GRADLE_PATHS, 'gradle');
  const manifest = manifestFile ? parseManifest(manifestFile.text) : undefined;
  const gradle = gradleFile ? parseGradle(gradleFile.text) : {};
  const features = (details.features ?? []).map(item => (typeof item === 'string' ? { title: item } : item));
  return {
    packageName: details.packageName ?? gradle.packageName ?? manifest?.packageName,
    minSdk: details.minSdk ?? gradle.minSdk ?? manifest?.minSdk,
    targetSdk: details.targetSdk ?? gradle.targetSdk ?? manifest?.targetSdk,
    version: details.version ?? gradle.version ?? manifest?.version,
    manifestPath: manifestFile?.path,
    permissions: manifest?.permissions,
    features,
  };
}

const ANDROID_VERSIONS: Record<number, string> = {
  16: '4.1',
  17: '4.2',
  18: '4.3',
  19: '4.4',
  21: '5.0',
  22: '5.1',
  23: '6.0',
  24: '7.0',
  25: '7.1',
  26: '8.0',
  27: '8.1',
  28: '9',
  29: '10',
  30: '11',
  31: '12',
  32: '12L',
  33: '13',
  34: '14',
  35: '15',
  36: '16',
};

/** "Android 8.0 (API level 26)", or "API level 99" when the version name is not known. */
export function androidVersion(apiLevel: number): string {
  const name = ANDROID_VERSIONS[apiLevel];
  return name ? `Android ${name} (API level ${apiLevel})` : `API level ${apiLevel}`;
}
