import { commonPages, overviewPage } from '../shared.ts';
import type { PageSpec, TemplateContext } from '../types.ts';

/**
 * Page set for filter lists and data repos (type 'data').
 *
 * Required pages (contract 2026-12-09): home, subscribe links, stats, changelog, license.
 *
 * STUB: returns the overview plus the common pages (changelog, docs, privacy,
 * terms) for whatever data the project has. The data template owner replaces
 * this body. Keep the export name `pages` and the signature. Read manifests
 * from ctx.projectRoot, put type-specific config in project.details and
 * document its shape here. Edit only files in this folder.
 */
export function pages(ctx: TemplateContext): PageSpec[] {
  return [overviewPage(ctx), ...commonPages(ctx)];
}
