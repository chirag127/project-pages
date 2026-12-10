# project-pages

Astro Starlight project site generator for all 8 repo types, using the default Starlight theme.

## Commands

- Build sample site: `npm run build` (prints `Built 8 projects, <N> project pages, into dist` and the plugin list).
- Tests: `npm test` (runs `node --test "tests/**/*.test.ts"`, exits 0 with all passing).
- Lint: `npm run lint` (runs `biome check .`, exits 0 with 0 errors and 0 warnings).
- Typecheck: `npm run typecheck` (runs `tsc --noEmit`, exits 0 with no output).

## Layout

- `schema/site.config.schema.json`: JSON Schema 2020-12 for target repos' `site.config.json`.
- `src/config/`: TypeScript types (`types.ts`) and Ajv validator (`load.ts`).
- `src/legal/render.ts`: privacy policy and terms generator with `"needs review"` handling.
- `src/templates/`: registry (`index.ts`), shared helpers (`shared.ts`), types (`types.ts`), and 8 per-type folders (`extension`, `userscript`, `cli`, `library`, `plugin`, `webapp`, `android`, `data`).
- `src/build/`: Markdown helpers (`markdown.ts`), base path (`base.ts`), Git (`git.ts`), GitHub API (`github.ts`), README sections (`readme.ts`), extra project pages (`extra-pages.ts`) and the Astro site builder (`site.ts`, writes `astro.config.mjs` into the work folder).
- `app/`: static Starlight shell copied into each build work folder (`ProjectIndex.astro`, layout CSS).
- `bin/`: `build-site.ts` CLI.
- `sample/`: sample target repo covering all 8 types plus a News folder.
- `tests/`: `node:test` suites for the loader, schema, legal renderer, and site preparation.
- `okf/index.md`: durable repository knowledge notes.

## Rules

- Keep `schema/site.config.schema.json` and `src/config/types.ts` in sync.
- Templates own only their own `src/templates/<type>/` folder. Keep the `pages(ctx)` export and signature.
- Never compute `legal.lastUpdated`; render the date given in config.
- Use Starlight's default theme with its built-in light and dark switch. Keep custom CSS limited to layout using Starlight variables.
- Never put private paths, secrets, or local proxy addresses in this public repo.
