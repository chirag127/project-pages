---
okf_version: "0.3"
title: project-pages knowledge
description: Durable notes for the project-pages Starlight site generator.
license: MIT
---

# project-pages knowledge

- Purpose: generate one combined Astro Starlight site per repo (including umbrella repos) from `site.config.json`, deployed to Cloudflare Pages.
- Theme: `app/src/styles/clear-paper.css` was written from the locked 2026-12-09 Clear Paper Starlight values because `../clear-paper/web/starlight-theme.css` did not exist yet when this repo was created. Run `npm run sync-theme` once that generated file is published.
- Light-only enforcement: both `:root[data-theme="dark"]` and `:root[data-theme="light"]` map to the Clear Paper light palette, `ThemeProvider.astro` sets `data-theme="light"`, `ThemeSelect.astro` renders nothing, and Expressive Code uses `github-light` with `useStarlightDarkModeSwitch: false`.
- Blog/News: `starlight-blog` is enabled only when `site.newsDir` is set. It uses `navigation: 'none'` so it does not collide with the `ThemeSelect` override, and the sidebar adds a `News` link.
- Legal pages: `src/legal/render.ts` renders `privacy` and `terms` from `project.legal`. Missing facts must be `"needs review"` (never guessed); the page shows a Starlight caution aside and `bin/build-site.ts` prints a warning. `lastUpdated` is required as `YYYY-MM-DD` and rendered verbatim.
- Template contract: each `src/templates/<type>/index.ts` exports `pages(ctx: TemplateContext): PageSpec[] | Promise<PageSpec[]>`. The first returned page must have `slug: ""` (the project overview page).
