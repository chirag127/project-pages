#!/usr/bin/env node
/**
 * Copy the official Clear Paper Starlight theme into app/src/styles/clear-paper.css.
 *
 *   node bin/sync-theme.ts [--from <path>]
 *
 * Default source: ../clear-paper/web/starlight-theme.css next to this repo.
 */
import { copyFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { APP_DIR, PACKAGE_ROOT } from '../src/build/site.ts';

const { values } = parseArgs({ options: { from: { type: 'string' } }, strict: true });
const source = values.from
  ? resolve(values.from)
  : resolve(PACKAGE_ROOT, '..', 'clear-paper', 'web', 'starlight-theme.css');
const target = join(APP_DIR, 'src', 'styles', 'clear-paper.css');

if (!existsSync(source)) {
  console.error(`Theme file not found: ${source}. Kept the current ${target}.`);
  process.exitCode = 1;
} else {
  copyFileSync(source, target);
  console.log(`Copied ${source} to ${target}`);
}
