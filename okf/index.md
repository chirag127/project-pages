---
okf_version: "0.3"
title: project-pages knowledge
description: Durable notes for the project-pages Starlight site generator.
license: MIT
---

# project-pages knowledge

- Purpose: generate one combined Astro Starlight site per repo (including umbrella repos) from `site.config.json`, deployed to Cloudflare Pages.
- Theme (2026-12-10): uses Starlight's default theme with its built-in light and dark switch. `app/src/styles/project-index.css` provides home page list layout using Starlight's `--sl-*` variables so both light and dark modes work without theme overrides.
- Blog/News: `starlight-blog` is enabled only when `site.newsDir` is set. It uses `navigation: 'none'` and the sidebar adds a `News` link.
- Legal pages: `src/legal/render.ts` renders `privacy` and `terms` from `project.legal`. Missing facts must be `"needs review"` (never guessed); the page shows a Starlight caution aside and `bin/build-site.ts` prints a warning. `lastUpdated` is required as `YYYY-MM-DD` and rendered verbatim.
- Template contract: each `src/templates/<type>/index.ts` exports `pages(ctx: TemplateContext): PageSpec[] | Promise<PageSpec[]>`. The first returned page must have `slug: ""` (the project overview page).
- Feature set (2026-12-10): site.ts writes `astro.config.mjs` into the work folder because `starlight-image-zoom` and `starlight-llms-txt` ship TypeScript source that Node cannot load from node_modules (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING); Vite can. Plugins: links-validator 0.27.2, image-zoom 0.16.3, llms-txt 0.12.0 (needs `site.url`), blog 0.31.1. A local `MarkdownContent` override wraps both image zoom and the blog override; starlight-blog's "already have an override" warning is expected.
- Pages from repo data only: README sections (features, usage, configuration, faq, troubleshooting), GitHub releases or Git tags for thin changelogs, roadmap from open milestones and issues (needs `GITHUB_TOKEN`), source file tree. Projects that share a folder with others (an umbrella repo root) get no README or source pages. Slugs `projects`, `compare`, `changelog` and `404` are reserved.
- `site.base` sets Astro `base`. Generated links use `withBase`; sidebar links stay unprefixed because Starlight adds the base.
- Stagnant-file review (2026-12-26, chirag127/project-pages#1): all 10 flagged files reviewed — `tsconfig.json`, `tests/schema.test.ts`, and `tests/templates-*.test.ts` (webapp, userscript, plugin, library, extension, data, cli, android). Each is current, well-formed and fully covered by `npm test` (145/145 passing) and `tsc --noEmit` clean. No code changes required; all files marked reviewed. Per-file review issues: #2-#11.

