import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import type { SiteConfig } from './types.ts';

export const SCHEMA_PATH = fileURLToPath(new URL('../../schema/site.config.schema.json', import.meta.url));

export const CONFIG_FILE_NAME = 'site.config.json';

/** Thrown when a config file cannot be read, parsed or validated. */
export class ConfigError extends Error {
  readonly source: string;
  readonly issues: string[];

  constructor(source: string, issues: string[]) {
    super(`${source} is not valid:\n${issues.map(issue => `  - ${issue}`).join('\n')}`);
    this.name = 'ConfigError';
    this.source = source;
    this.issues = issues;
  }
}

let cachedValidator: ValidateFunction | undefined;

function getValidator(): ValidateFunction {
  if (!cachedValidator) {
    const schema: unknown = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    cachedValidator = ajv.compile(schema as object);
  }
  return cachedValidator;
}

function formatError(error: ErrorObject): string {
  const where = error.instancePath || '(root)';
  const params = error.params as Record<string, unknown>;
  if (error.keyword === 'additionalProperties') {
    return `${where}: unknown property "${String(params.additionalProperty)}"`;
  }
  if (error.keyword === 'enum') {
    const allowed = (params.allowedValues as unknown[]).map(String).join(', ');
    return `${where}: must be one of ${allowed}`;
  }
  return `${where}: ${error.message ?? 'is not valid'}`;
}

/** True when a path is relative, uses forward slashes and stays inside the repo. */
export function isRepoRelativePath(value: string): boolean {
  if (isAbsolute(value) || value.startsWith('/') || value.includes('\\') || /^[a-z]+:/i.test(value)) {
    return false;
  }
  return !value.split('/').includes('..');
}

/** Top-level pages every site has. Projects may not use these slugs. */
export const RESERVED_SLUGS = ['projects', 'compare', 'changelog', '404'];

function checkSemantics(config: SiteConfig): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  const pathFields = ['path', 'changelogFile', 'docsDir'] as const;

  if (config.site.newsDir !== undefined && !isRepoRelativePath(config.site.newsDir)) {
    issues.push('/site/newsDir: must be a repo-relative path');
  }

  config.projects.forEach((project, index) => {
    const where = `/projects/${index}`;
    if (seen.has(project.slug)) {
      issues.push(`${where}/slug: "${project.slug}" is used by more than one project`);
    }
    seen.add(project.slug);
    if (config.site.newsDir !== undefined && project.slug === 'news') {
      issues.push(`${where}/slug: "news" is reserved for the news section`);
    }
    if (RESERVED_SLUGS.includes(project.slug)) {
      issues.push(`${where}/slug: "${project.slug}" is reserved for a site page`);
    }
    for (const field of pathFields) {
      const value = project[field];
      if (value !== undefined && !isRepoRelativePath(value)) {
        issues.push(`${where}/${field}: must be a repo-relative path`);
      }
    }
    project.screenshots?.forEach((shot, shotIndex) => {
      if (!/^https:\/\//.test(shot.src) && !isRepoRelativePath(shot.src)) {
        issues.push(`${where}/screenshots/${shotIndex}/src: must be an https URL or a repo-relative path`);
      }
    });
  });
  return issues;
}

/** Validate parsed JSON against the schema and the rules the schema cannot express. */
export function validateSiteConfig(data: unknown, source = CONFIG_FILE_NAME): SiteConfig {
  const validate = getValidator();
  if (!validate(data)) {
    throw new ConfigError(source, (validate.errors ?? []).map(formatError));
  }
  const config = data as SiteConfig;
  const issues = checkSemantics(config);
  if (issues.length > 0) {
    throw new ConfigError(source, issues);
  }
  return config;
}

/** Read, parse and validate a site.config.json file. */
export function loadSiteConfig(file: string): SiteConfig {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new ConfigError(file, [`cannot read file: ${(error as Error).message}`]);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(file, [`invalid JSON: ${(error as Error).message}`]);
  }
  return validateSiteConfig(data, file);
}

/** Default config location in a target repo. */
export function configPathFor(repoRoot: string): string {
  return join(repoRoot, CONFIG_FILE_NAME);
}
