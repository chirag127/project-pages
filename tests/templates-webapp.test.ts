import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';
import type { ProjectConfig, SiteConfig } from '../src/config/types.ts';
import type { PageSpec, TemplateContext } from '../src/templates/types.ts';
import { manifestInstallable, pages, parseDetails } from '../src/templates/webapp/index.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

function sampleContext(): TemplateContext {
  const config: SiteConfig = loadSiteConfig(configPathFor(SAMPLE_REPO));
  const project = config.projects.find(item => item.type === 'webapp');
  assert.ok(project, 'the sample config has a webapp project');
  return { site: config.site, project, repoRoot: SAMPLE_REPO, projectRoot: SAMPLE_REPO };
}

function bySlug(list: PageSpec[], slug: string): PageSpec {
  const page = list.find(item => item.slug === slug);
  assert.ok(page, `page "${slug}" exists`);
  return page;
}

describe('webapp template', () => {
  const dir = mkdtempSync(join(tmpdir(), 'project-pages-webapp-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('builds the page list for the sample webapp', () => {
    const list = pages(sampleContext());
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'launch', 'features', 'privacy', 'terms', 'support'],
    );

    const home = bySlug(list, '');
    assert.equal(home.format, 'mdx');
    const hero = home.frontmatter?.hero as { actions: { text: string; link: string }[] };
    assert.equal(hero.actions[0]?.link, 'https://unit-calc.pages.dev');
    assert.equal(hero.actions[0]?.text, 'Open Unit Calc');
    assert.match(home.body, /<LinkCard title=\{"Privacy policy"\} href=\{"\/unit-calc\/privacy\/"\}/);

    const launch = bySlug(list, 'launch');
    assert.match(launch.body, /<LinkButton href=\{"https:\/\/unit-calc\.pages\.dev"\} icon="external">/);
    assert.match(launch.body, /<Steps>/);
    assert.doesNotMatch(launch.body, /<Tabs/, 'the sample app has no web manifest, so no install tabs');

    assert.match(bySlug(list, 'features').body, /Feature list not written yet/);
    assert.match(bySlug(list, 'privacy').body, /Last updated: 2026-12-09/);
    assert.match(bySlug(list, 'support').body, /github\.com\/chirag127\/unit-calc\/issues/);
  });

  test('adds screenshots, changelog and install tabs when the project has them', () => {
    const repo = join(dir, 'full');
    mkdirSync(join(repo, 'app', 'public'), { recursive: true });
    mkdirSync(join(repo, 'shots'), { recursive: true });
    writeFileSync(join(repo, 'app', 'public', 'manifest.webmanifest'), JSON.stringify({ display: 'standalone' }));
    writeFileSync(join(repo, 'shots', 'main.png'), 'png');
    writeFileSync(join(repo, 'CHANGELOG.md'), '# Changelog\n\n## 2.0.0 (2026-12-01)\n\n- New look.\n');

    const project: ProjectConfig = {
      slug: 'demo-app',
      name: 'Demo <App>',
      type: 'webapp',
      repoUrl: 'https://github.com/example/demo-app',
      summary: 'A {demo} app.',
      path: 'app',
      changelogFile: 'CHANGELOG.md',
      screenshots: [{ src: 'shots/main.png', alt: 'The "main" screen', caption: 'Main screen' }],
      details: {
        launchUrl: 'https://demo.example.org',
        features: [
          'One',
          { title: 'Two & more', description: 'Works offline.', icon: 'rocket' },
          'Three',
          'Four',
          'Five',
        ],
        requirements: ['A browser with JavaScript on'],
      },
    };
    const ctx: TemplateContext = {
      site: { title: 'T', description: 'D' },
      project,
      repoRoot: repo,
      projectRoot: join(repo, 'app'),
    };
    const list = pages(ctx);
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'launch', 'features', 'screenshots', 'changelog', 'privacy', 'terms', 'support'],
    );

    const home = bySlug(list, '');
    assert.match(home.body, /See all 5 features/);
    assert.match(home.body, /Latest release: 2\.0\.0 \(2026-12-01\)/);
    assert.match(home.body, /title=\{"Two &#38; more"\} icon=\{"rocket"\}/);
    const hero = home.frontmatter?.hero as { title: string; tagline: string };
    assert.equal(hero.title, 'Demo &#60;App&#62;');

    assert.match(bySlug(list, 'launch').body, /<Tabs syncKey="webapp-install">/);
    assert.match(bySlug(list, 'launch').body, /A browser with JavaScript on/);

    const shots = bySlug(list, 'screenshots');
    assert.match(shots.body, /alt=\{"The \\"main\\" screen"\}/);
    assert.deepEqual(shots.assets?.[0]?.to, 'demo-app/screenshots/1-main.png');

    assert.match(bySlug(list, 'changelog').body, /New look/);
    assert.match(bySlug(list, 'privacy').body, /Needs review/);
    assert.match(bySlug(list, 'terms').body, /Needs review/);
  });

  test('shows a needs-review notice when there is no launch link', () => {
    const ctx = sampleContext();
    const { homepage: _homepage, ...rest } = ctx.project;
    const list = pages({ ...ctx, project: rest });
    const home = bySlug(list, '');
    const hero = home.frontmatter?.hero as { actions: { text: string }[] };
    assert.equal(
      hero.actions.some(action => action.text.startsWith('Open')),
      false,
    );
    assert.match(bySlug(list, 'launch').body, /The launch link for Unit Calc is not set yet/);
  });

  test('rejects wrong details with the field path', () => {
    const base = sampleContext().project;
    assert.throws(() => parseDetails({ ...base, details: { launchUrl: 'ftp://x' } }), /details\.launchUrl/);
    assert.throws(
      () => parseDetails({ ...base, details: { features: [{ title: 'A', icon: 'nope' }] } }),
      /details\.features\[0\]\.icon/,
    );
    assert.throws(() => parseDetails({ ...base, details: { installable: 'yes' } }), /details\.installable/);
  });

  test('reads web manifests and skips extension manifests', () => {
    const root = join(dir, 'manifests');
    mkdirSync(root, { recursive: true });
    assert.equal(manifestInstallable(root), undefined);
    writeFileSync(join(root, 'site.webmanifest'), JSON.stringify({ display: 'browser' }));
    assert.equal(manifestInstallable(root), false);
    const ext = join(dir, 'extension');
    mkdirSync(join(ext, 'public'), { recursive: true });
    writeFileSync(join(ext, 'public', 'manifest.json'), JSON.stringify({ manifest_version: 3, display: 'standalone' }));
    assert.equal(manifestInstallable(ext), undefined);
  });
});
