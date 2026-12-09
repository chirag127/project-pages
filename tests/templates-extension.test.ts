import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';
import type { ProjectConfig } from '../src/config/types.ts';
import { readExtensionDetails } from '../src/templates/extension/details.ts';
import { pages } from '../src/templates/extension/index.ts';
import { readManifest } from '../src/templates/extension/manifest.ts';
import { jsxString } from '../src/templates/extension/mdx.ts';
import { explainHost } from '../src/templates/extension/permissions.ts';
import type { PageSpec, TemplateContext } from '../src/templates/types.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

function sampleContext(): TemplateContext {
  const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
  const project = config.projects.find(item => item.type === 'extension');
  assert.ok(project, 'the sample config has an extension project');
  return { site: config.site, project, repoRoot: SAMPLE_REPO, projectRoot: SAMPLE_REPO };
}

function bySlug(list: PageSpec[], slug: string): PageSpec {
  const page = list.find(item => item.slug === slug);
  assert.ok(page, `page "${slug}" exists`);
  return page;
}

describe('extension template with the sample config', () => {
  const ctx = sampleContext();
  const list = pages(ctx);

  test('builds the contract page set in order', () => {
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'features', 'install', 'screenshots', 'permissions', 'changelog', 'privacy', 'terms', 'support'],
    );
    const slugs = list.map(page => page.slug);
    assert.equal(new Set(slugs).size, slugs.length, 'slugs are unique');
  });

  test('home page uses Starlight components and the latest release', () => {
    const home = bySlug(list, '');
    assert.equal(home.format, 'mdx');
    assert.equal(home.title, 'Tab Tidy');
    assert.match(home.body, /^import \{ [A-Za-z, ]+ \} from '@astrojs\/starlight\/components';/);
    for (const name of ['Badge', 'Card', 'CardGrid', 'LinkButton', 'LinkCard']) {
      assert.match(home.body.split('\n')[0] ?? '', new RegExp(`\\b${name}\\b`), name);
    }
    assert.match(home.body, /<Badge text=\{"Latest release: 1\.1\.0 \(2026-12-01\)"\}/);
    assert.match(home.body, /<LinkButton href=\{"\/tab-tidy\/install\/"\}/);
    assert.match(home.body, /<Card title=\{"Find duplicate tabs"\} icon="star">/);
    assert.match(home.body, /icon="chrome" iconPlacement="start">\{"Chrome Web Store"\}<\/LinkButton>/);
    assert.match(home.body, /<img src=\{"\/tab-tidy\/screenshots\/1-popup\.png"\} alt=\{"The Tab Tidy popup/);
  });

  test('install page has store tabs with steps and buttons', () => {
    const install = bySlug(list, 'install');
    assert.equal(install.format, 'mdx');
    assert.match(install.body, /<Tabs syncKey="pp-store">/);
    for (const label of ['Chrome Web Store', 'Microsoft Edge Add-ons', 'Firefox Add-ons']) {
      assert.match(install.body, new RegExp(`<TabItem label=\\{"${label}"\\}`), label);
    }
    assert.match(install.body, /<Steps>\n\n1\. Open the Chrome Web Store page:/);
    assert.match(install.body, /href=\{"https:\/\/chromewebstore\.google\.com\/detail\/example"\}/);
    assert.doesNotMatch(install.body, /Load unpacked/, 'no source install when stores exist');
  });

  test('screenshots page copies files and keeps alt text and captions', () => {
    const page = bySlug(list, 'screenshots');
    assert.equal(page.assets?.length, 1);
    assert.equal(page.assets?.[0]?.to, 'tab-tidy/screenshots/1-popup.png');
    assert.match(page.body, /alt=\{"The Tab Tidy popup with a list of duplicate tabs"\}/);
    assert.match(page.body, /<figcaption>\{"The popup lists duplicate tabs\."\}<\/figcaption>/);
  });

  test('permissions page without a manifest is marked needs review', () => {
    const page = bySlug(list, 'permissions');
    assert.match(page.body, /:::caution\[Needs review\]/);
    assert.match(
      page.body,
      /\| `tabs` \| See the address and title of your tabs\. \| Reads tab URLs to find duplicates\. \|/,
    );
  });

  test('changelog, legal and support pages render', () => {
    assert.match(bySlug(list, 'changelog').body, /## 1\.1\.0 \(2026-12-01\)/);
    assert.match(bySlug(list, 'privacy').body, /Last updated: 2026-12-09/);
    assert.match(bySlug(list, 'terms').body, /Last updated: 2026-12-09/);
    assert.match(bySlug(list, 'support').body, /href=\{"https:\/\/github\.com\/chirag127\/tab-tidy\/issues"\}/);
  });
});

describe('extension template with a manifest', () => {
  const root = mkdtempSync(join(tmpdir(), 'project-pages-ext-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'src'));
  writeFileSync(
    join(root, 'src', 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Demo',
      version: '2.3.4',
      permissions: ['storage', 'alarms'],
      optional_permissions: ['downloads'],
      host_permissions: ['https://*.example.com/*'],
      content_scripts: [{ matches: ['https://news.example.org/*'], js: ['content.js'] }],
      browser_specific_settings: { gecko: { id: 'demo@example.com' } },
    }),
  );
  const project: ProjectConfig = {
    slug: 'demo',
    name: 'Demo <Ext>',
    type: 'extension',
    repoUrl: 'https://github.com/a/demo',
    summary: 'A {demo} extension.',
    legal: {
      lastUpdated: '2026-12-09',
      dataCollected: [],
      dataStored: [],
      dataSent: [],
      retention: 'None.',
      permissions: [{ name: 'storage', reason: 'Saves settings.' }],
    },
    details: {
      features: [{ title: 'Fast <b>', description: 'Works {now}.' }],
      permissionReasons: { alarms: 'Checks daily.' },
    },
  };
  const ctx: TemplateContext = { site: { title: 'T', description: 'D' }, project, repoRoot: root, projectRoot: root };
  const list = pages(ctx);

  test('reads the manifest from a default path', () => {
    const manifest = readManifest(ctx, undefined);
    assert.equal(manifest?.path, 'src/manifest.json');
    assert.equal(manifest?.version, '2.3.4');
    assert.deepEqual(manifest?.hostPermissions, ['https://*.example.com/*']);
    assert.equal(manifest?.gecko, true);
  });

  test('permissions page lists every manifest entry with its reason', () => {
    const body = bySlug(list, 'permissions').body;
    assert.match(body, /\| `storage` \| .+ \| Saves settings\. \|/);
    assert.match(body, /\| `alarms` \| Run tasks on a schedule\. \| Checks daily\. \|/);
    assert.match(
      body,
      /\| `https:\/\/\*\.example\.com\/\*` \| Read and change data on example\.com and its subdomains\. \| Needs review \|/,
    );
    assert.match(body, /## Optional permissions/);
    assert.match(body, /\| `downloads` \|/);
    assert.match(body, /## Where it runs in pages/);
    assert.match(body, /\[src\/manifest\.json\]\(https:\/\/github\.com\/a\/demo\/blob\/HEAD\/src\/manifest\.json\)/);
  });

  test('install page without stores shows source tabs, including Firefox', () => {
    const body = bySlug(list, 'install').body;
    assert.match(body, /<Tabs syncKey="pp-browser">/);
    assert.match(body, /Select \*\*Load unpacked\*\* and choose the `src` folder\./);
    assert.match(body, /<TabItem label="Firefox" icon="firefox">/);
    assert.match(body, /git clone https:\/\/github\.com\/a\/demo\.git/);
  });

  test('config text never becomes markup', () => {
    const home = bySlug(list, '').body;
    assert.match(home, /<Badge text=\{"Version 2\.3\.4"\}/);
    assert.match(home, /A \\\{demo\\\} extension\./);
    assert.match(home, /<Card title=\{"Fast &lt;b&gt;"\}/);
    assert.doesNotMatch(home, /<b>/);
    assert.equal(jsxString('a{b}<c>'), '{"a\\u007bb\\u007d\\u003cc\\u003e"}');
  });

  test('missing legal data gives needs-review legal pages', () => {
    const bare = pages({ ...ctx, project: { ...project, legal: undefined } });
    assert.match(bySlug(bare, 'privacy').body, /:::caution\[Needs review\]/);
    assert.match(bySlug(bare, 'terms').body, /:::caution\[Needs review\]/);
    assert.match(bySlug(bare, 'permissions').body, /\| Needs review \|/);
  });
});

describe('extension details and helpers', () => {
  const base: ProjectConfig = {
    slug: 'x',
    name: 'X',
    type: 'extension',
    repoUrl: 'https://github.com/a/x',
    summary: 'S',
  };

  test('unknown details fields fail the build', () => {
    assert.throws(
      () => readExtensionDetails({ ...base, details: { featurs: [] } }),
      /details\.featurs is not a known field/,
    );
    assert.throws(() => readExtensionDetails({ ...base, details: { features: [1] } }), /features\[0\]/);
  });

  test('a missing explicit manifest fails the build', () => {
    const ctx: TemplateContext = {
      site: { title: 'T', description: 'D' },
      project: base,
      repoRoot: SAMPLE_REPO,
      projectRoot: SAMPLE_REPO,
    };
    assert.throws(() => readManifest(ctx, 'nope/manifest.json'), /details\.manifest not found/);
  });

  test('host patterns are explained in plain words', () => {
    assert.equal(explainHost('<all_urls>'), 'Read and change data on all websites.');
    assert.equal(explainHost('https://example.com/*'), 'Read and change data on example.com.');
  });
});
