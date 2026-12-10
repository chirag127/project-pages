import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeBase, withBase } from '../src/build/base.ts';
import { historyFromChangelog, rewriteRelativeLinks } from '../src/build/extra-pages.ts';
import { githubRepo } from '../src/build/github.ts';
import { normalizeHeading, splitSections } from '../src/build/readme.ts';
import { prepareSite } from '../src/build/site.ts';
import { ConfigError, configPathFor, loadSiteConfig, validateSiteConfig } from '../src/config/load.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

describe('base path helpers', () => {
  test('normalizeBase trims slashes and maps the root to ""', () => {
    assert.equal(normalizeBase(undefined), '');
    assert.equal(normalizeBase('/'), '');
    assert.equal(normalizeBase('userscripts'), '/userscripts');
    assert.equal(normalizeBase('/a/b/'), '/a/b');
  });

  test('withBase prefixes root-relative paths and refuses others', () => {
    assert.equal(withBase(undefined, '/x/'), '/x/');
    assert.equal(withBase('/userscripts/', '/x/'), '/userscripts/x/');
    assert.throws(() => withBase('/a', 'x/'), /root-relative/);
  });
});

describe('README helpers', () => {
  test('splitSections ignores headings inside code fences', () => {
    const { intro, sections } = splitSections(
      '# T\n\nIntro\n\n## Usage\n\n```md\n## not a heading\n```\n\n## FAQ\n\nQ?',
    );
    assert.equal(intro, '# T\n\nIntro');
    assert.deepEqual(
      sections.map(section => section.heading),
      ['Usage', 'FAQ'],
    );
    assert.match(sections[0]?.body ?? '', /## not a heading/);
  });

  test('normalizeHeading drops emoji and punctuation', () => {
    assert.equal(normalizeHeading('🕹️ Usage'), 'usage');
    assert.equal(normalizeHeading('Known limitations:'), 'known limitations');
  });

  test('rewriteRelativeLinks points relative links and images at GitHub', () => {
    const out = rewriteRelativeLinks(
      '[a](docs/a.md) ![i](./img.png) [b](https://x.org) [c](#top)',
      'https://github.com/o/r/blob/HEAD/',
      'https://github.com/o/r/raw/HEAD/',
    );
    assert.equal(
      out,
      '[a](https://github.com/o/r/blob/HEAD/docs/a.md) ![i](https://github.com/o/r/raw/HEAD/img.png) [b](https://x.org) [c](#top)',
    );
  });
});

describe('history and GitHub helpers', () => {
  test('historyFromChangelog reads version headings with dates', () => {
    assert.deepEqual(historyFromChangelog('## 1.1.0 (2026-12-01)\n\n- x\n\n## 1.0.0\n', '/c/'), [
      { name: '1.1.0', date: '2026-12-01', url: '/c/' },
      { name: '1.0.0', date: undefined, url: '/c/' },
    ]);
  });

  test('githubRepo parses github.com URLs only', () => {
    assert.equal(githubRepo('https://github.com/chirag127/project-pages'), 'chirag127/project-pages');
    assert.equal(githubRepo('https://github.com/a/b.git'), 'a/b');
    assert.equal(githubRepo('https://gitlab.com/a/b'), undefined);
  });
});

describe('site config: base and reserved slugs', () => {
  const minimal = () => ({
    site: { title: 'T', description: 'D' } as Record<string, unknown>,
    projects: [{ slug: 'one', name: 'One', type: 'cli', repoUrl: 'https://github.com/a/one', summary: 'S' }],
  });

  test('accepts a base path', () => {
    const data = minimal();
    data.site.base = '/userscripts';
    assert.equal(validateSiteConfig(data).site.base, '/userscripts');
  });

  test('rejects a base path with spaces', () => {
    const data = minimal();
    data.site.base = '/a b';
    assert.throws(() => validateSiteConfig(data), ConfigError);
  });

  test('reserves the site-level page slugs', () => {
    for (const slug of ['projects', 'compare', 'changelog']) {
      const data = minimal();
      const first = data.projects[0];
      assert.ok(first);
      first.slug = slug;
      assert.throws(() => validateSiteConfig(data), /reserved for a site page/);
    }
  });
});

describe('prepareSite: site pages, plugins and base', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'project-pages-extras-'));
  after(() => rmSync(workDir, { recursive: true, force: true }));

  test('writes the umbrella pages, plugins and base-aware links', async () => {
    const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
    config.site.base = '/sample';
    const prepared = await prepareSite({
      config,
      repoRoot: SAMPLE_REPO,
      workDir,
      outDir: join(workDir, 'dist'),
      configFile: configPathFor(SAMPLE_REPO),
    });
    const docs = join(workDir, 'src', 'content', 'docs');
    const read = (path: string) => readFileSync(join(docs, path), 'utf8');

    const home = read('index.mdx');
    assert.match(home, /template: splash/);
    assert.match(home, /link: \/sample\/projects\//);
    assert.match(home, /<ProjectIndex \/>/);
    assert.match(read('projects.md'), /\[Tab Tidy\]\(\/sample\/tab-tidy\/\)/);
    assert.match(read('compare.md'), /\| Project \| Type \| Latest version \|/);
    assert.match(read('changelog.md'), /\| 2026-12-01 \| \[Tab Tidy\]\(\/sample\/tab-tidy\/\) \| \[1\.1\.0\]/);
    assert.match(read('404.md'), /\/sample\/projects\//);
    assert.match(read('tab-tidy/install.mdx'), /\]\(\/sample\/tab-tidy\/permissions\/\)/);
    assert.match(read('tab-tidy/terms.md'), /\(\/sample\/tab-tidy\/privacy\/\)/);
    assert.match(read('tab-tidy/screenshots.mdx'), /src=\{"\/sample\/tab-tidy\/screenshots\/1-popup\.png"\}/);
    assert.match(
      read('tab-tidy/install.mdx'),
      /editUrl: https:\/\/github\.com\/chirag127\/project-pages\/edit\/HEAD\/sample\/site\.config\.json/,
    );
    assert.match(
      read('projects.md'),
      /editUrl: https:\/\/github\.com\/chirag127\/project-pages\/edit\/HEAD\/sample\/site\.config\.json/,
    );

    const astro = readFileSync(join(workDir, 'astro.config.mjs'), 'utf8');
    assert.match(astro, /"base": "\/sample"/);
    for (const plugin of ['starlightLinksValidator', 'starlightImageZoom', 'starlightLlmsTxt', 'starlightBlog']) {
      assert.match(astro, new RegExp(plugin));
    }
    assert.deepEqual(prepared.plugins, [
      'starlightLinksValidator',
      'starlightImageZoom',
      'starlightLlmsTxt',
      'starlightBlog',
    ]);
    assert.match(readFileSync(join(workDir, 'public', 'robots.txt'), 'utf8'), /pages\.dev\/sample\/sitemap-index\.xml/);

    const tabTidy = prepared.projects.find(project => project.slug === 'tab-tidy');
    assert.equal(tabTidy?.history[0]?.name, '1.1.0');
    assert.ok(tabTidy?.pages.some(page => page.slug === 'support'));
    for (const project of prepared.projects) {
      assert.ok(
        project.pages.some(page => page.slug === 'support'),
        `${project.slug} has a support page`,
      );
    }
  });
});
