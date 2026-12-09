# project-pages

Project sites for every repo type. Built with Astro Starlight, `starlight-blog` when a repo has news, and the Clear Paper light theme.

One `site.config.json` in a target repo builds one combined site with a home page (search and type filters) and a page set per project. Umbrella repos stay under the Cloudflare Pages project limit by building all their projects into one site.

## Requirements

- Node.js 24 or newer (runs `.ts` files directly).

## Quick start

```sh
npm install
npm test
npm run lint
npm run build
```

`npm run build` builds the sample site in `sample/` (all 8 project types plus a News section) into `dist/`.

## Build a target repo

```sh
node bin/build-site.ts --repo ../my-repo --out ../my-repo/dist
```

Options:

- `--repo <path>`: target repo (default `.`).
- `--out <dist>`: output folder for the built site (default `dist`).
- `--config <file>`: config path (default `<repo>/site.config.json`).
- `--keep`: keep the generated Astro project in `.build/` for debugging.

## Config schema

Target repos put `site.config.json` at the repo root. The JSON Schema is `schema/site.config.schema.json`.

Project types: `extension`, `userscript`, `cli`, `library`, `plugin`, `webapp`, `android`, `data`.

Privacy policy and terms are generated from each project's `legal` object (`lastUpdated`, `dataCollected`, `dataStored`, `dataSent`, `retention`, `permissions`, optional `contact` and `notes`). Fill each field from the real manifest and source code. If a field has not been checked yet, set it to `"needs review"` so the page displays a clear notice and the build prints a warning.

## Templates

Each project type has its own folder under `src/templates/<type>/index.ts`. It exports `pages(ctx)` returning a list of `PageSpec` entries. Shared helpers live in `src/templates/shared.ts`.

## Clear Paper theme

`app/src/styles/clear-paper.css` holds the light-only Clear Paper Starlight theme. Once `../clear-paper/web/starlight-theme.css` is published, run:

```sh
npm run sync-theme
```

## Deploy on Cloudflare Pages

Build command (from this repo against a target repo, or in CI):

```sh
node bin/build-site.ts --repo <target-repo> --out dist
```

Deploy the `dist/` folder with Cloudflare Pages (`wrangler pages deploy dist --project-name <name>`).

## License

MIT.
