# project-pages

Project sites for every repo type. Built with Astro Starlight (default theme with light and dark modes) and `starlight-blog` when a repo has news.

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
- `--strict-links`: fail the build when an internal link is broken.

Set `GITHUB_TOKEN` to add GitHub releases to changelogs and a roadmap page from open milestones and issues. The deploy workflow passes its own read-only token.

## What every site gets

Default Starlight theme with its light and dark switch, Pagefind search, a multi-level sidebar with count and version badges, table of contents, prev and next links, "Edit page" links to GitHub, "Last updated" dates from Git, a 404 page, a sitemap, and `robots.txt`.

Site pages: a home page with a hero, cards and a project catalogue with search and type filter, `/projects/` (all projects by type), `/compare/` (projects side by side) and `/changelog/` (releases across all projects).

Plugins: `starlight-links-validator`, `starlight-image-zoom`, `starlight-llms-txt` (when `site.url` is set) and `starlight-blog` (when `site.newsDir` is set).

Extra project pages, each only when the repo has the data: features, usage, configuration, FAQ and troubleshooting (from README sections), changelog (from the changelog file, GitHub releases or Git tags), roadmap (open milestones and issues), source code (a file tree of tracked files) and support.

Set `site.base` (for example `/userscripts`) to serve the site under a sub path. All links and assets follow it.

## Config schema

Target repos put `site.config.json` at the repo root. The JSON Schema is `schema/site.config.schema.json`.

Project types: `extension`, `userscript`, `cli`, `library`, `plugin`, `webapp`, `android`, `data`.

Privacy policy and terms are generated from each project's `legal` object (`lastUpdated`, `dataCollected`, `dataStored`, `dataSent`, `retention`, `permissions`, optional `contact` and `notes`). Fill each field from the real manifest and source code. If a field has not been checked yet, set it to `"needs review"` so the page displays a clear notice and the build prints a warning.

## Templates

Each project type has its own folder under `src/templates/<type>/index.ts`. It exports `pages(ctx)` returning a list of `PageSpec` entries. Shared helpers live in `src/templates/shared.ts`.

## Deploy on Cloudflare Pages

Build command (from this repo against a target repo, or in CI):

```sh
node bin/build-site.ts --repo <target-repo> --out dist
```

Deploy the `dist/` folder with Cloudflare Pages (`wrangler pages deploy dist --project-name <name>`).

## License

MIT.
