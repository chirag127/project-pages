/**
 * Template registry. One template per project type.
 * Each template lives in its own folder and exports `pages` (see ./types.ts).
 */
import type { ProjectType } from '../config/types.ts';
import { pages as android } from './android/index.ts';
import { pages as cli } from './cli/index.ts';
import { pages as data } from './data/index.ts';
import { pages as extension } from './extension/index.ts';
import { pages as library } from './library/index.ts';
import { pages as plugin } from './plugin/index.ts';
import type { TemplateFn } from './types.ts';
import { pages as userscript } from './userscript/index.ts';
import { pages as webapp } from './webapp/index.ts';

export const TEMPLATES: Record<ProjectType, TemplateFn> = {
  extension,
  userscript,
  cli,
  library,
  plugin,
  webapp,
  android,
  data,
};
