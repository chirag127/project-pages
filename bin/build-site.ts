#!/usr/bin/env node
/**
 * Build the combined project site for a repo.
 *
 *   node bin/build-site.ts --repo <path> --out <dist> [--config <file>] [--keep]
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { githubClient } from '../src/build/github.ts';
import { buildPrepared, PACKAGE_ROOT, prepareSite, shortPath } from '../src/build/site.ts';
import { ConfigError, configPathFor, loadSiteConfig } from '../src/config/load.ts';

const USAGE = `Usage: node bin/build-site.ts --repo <path> --out <dist> [--config <file>] [--keep]

  --repo    Target repo. Default: current folder.
  --out     Output folder for the built site. Default: dist.
  --config  Config file. Default: <repo>/site.config.json.
  --keep    Keep the generated Astro project in .build/ for debugging.
  --strict-links  Fail the build when an internal link is broken.

  Set GITHUB_TOKEN to add GitHub releases to changelogs and a roadmap page from open issues.`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      repo: { type: 'string', default: '.' },
      out: { type: 'string', default: 'dist' },
      config: { type: 'string' },
      keep: { type: 'boolean', default: false },
      'strict-links': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }

  const repoRoot = resolve(values.repo);
  const outDir = resolve(values.out);
  const configFile = values.config ? resolve(values.config) : configPathFor(repoRoot);
  const config = loadSiteConfig(configFile);

  const workDir = join(PACKAGE_ROOT, '.build', `${Date.now()}-${randomBytes(4).toString('hex')}`);
  mkdirSync(workDir, { recursive: true });
  try {
    const token = process.env.GITHUB_TOKEN?.trim();
    const github = token ? githubClient(token, message => console.warn(`warning: ${message}`)) : undefined;
    const site = await prepareSite({
      config,
      repoRoot,
      workDir,
      outDir,
      configFile,
      github,
      strictLinks: values['strict-links'],
    });
    for (const project of site.projects) {
      if (project.needsReview.length > 0) {
        console.warn(`warning: ${project.slug}: legal fields marked "needs review": ${project.needsReview.join(', ')}`);
      }
    }
    await buildPrepared(site);
    const pageCount = site.projects.reduce((sum, project) => sum + project.pages.length, 0);
    console.log(`Built ${site.projects.length} projects, ${pageCount} project pages, into ${shortPath(outDir)}`);
    console.log(`Starlight plugins: ${site.plugins.join(', ')}`);
  } finally {
    if (values.keep) {
      console.log(`Kept work folder: ${shortPath(workDir)}`);
    } else {
      rmSync(workDir, { recursive: true, force: true });
    }
  }
  return 0;
}

main().then(
  code => {
    process.exitCode = code;
  },
  (error: unknown) => {
    if (error instanceof ConfigError) {
      console.error(error.message);
    } else if (error instanceof Error && error.name === 'TypeError' && 'code' in error) {
      console.error(`${error.message}\n\n${USAGE}`);
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  },
);
