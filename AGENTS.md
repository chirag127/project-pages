# project-pages

Astro Starlight project site generator for all 8 repo types, styled with Clear Paper.

## Commands

- Build sample site: `npm run build` (prints `Built 8 projects, <N> project pages, into dist`).
- Tests: `npm test` (runs `node --test "tests/**/*.test.ts"`, exits 0 with all passing).
- Lint: `npm run lint` (runs `biome check .`, exits 0 with 0 errors and 0 warnings).
- Typecheck: `npm run typecheck` (runs `tsc --noEmit`, exits 0 with no output).
- Sync Clear Paper theme: `npm run sync-theme` (copies `../clear-paper/web/starlight-theme.css` into `app/src/styles/clear-paper.css`).

## Layout

- `schema/site.config.schema.json`: JSON Schema 2020-12 for target repos' `site.config.json`.
- `src/config/`: TypeScript types (`types.ts`) and Ajv validator (`load.ts`).
- `src/legal/render.ts`: privacy policy and terms generator with `"needs review"` handling.
- `src/templates/`: registry (`index.ts`), shared helpers (`shared.ts`), types (`types.ts`), and 8 per-type folders (`extension`, `userscript`, `cli`, `library`, `plugin`, `webapp`, `android`, `data`).
- `src/build/`: Markdown helpers (`markdown.ts`) and Astro site builder (`site.ts`).
- `app/`: static Starlight shell copied into each build work folder (Clear Paper theme, light-only overrides, `ProjectIndex.astro`).
- `bin/`: `build-site.ts` CLI and `sync-theme.ts`.
- `sample/`: sample target repo covering all 8 types plus a News folder.
- `tests/`: `node:test` suites for the loader, schema, legal renderer, and site preparation.
- `okf/index.md`: durable repository knowledge notes.

## Rules

- Keep `schema/site.config.schema.json` and `src/config/types.ts` in sync.
- Templates own only their own `src/templates/<type>/` folder. Keep the `pages(ctx)` export and signature.
- Never compute `legal.lastUpdated`; render the date given in config.
- Keep the site light-only with Clear Paper variables. Do not add a theme toggle.
- Never put private paths, secrets, or local proxy addresses in this public repo.
