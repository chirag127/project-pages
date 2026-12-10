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
