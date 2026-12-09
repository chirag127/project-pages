import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';
import type { ProjectConfig } from '../src/config/types.ts';
import type { TemplateContext } from '../src/templates/types.ts';
import { codeMismatches, pages } from '../src/templates/userscript/index.ts';
import { describeMatch, parseMetadata } from '../src/templates/userscript/metadata.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

function sampleContext(): TemplateContext {
  const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
  const project = config.projects.find(item => item.type === 'userscript');
  assert.ok(project, 'the sample config has a userscript project');
  return { site: config.site, project, repoRoot: SAMPLE_REPO, projectRoot: SAMPLE_REPO };
}

const SCRIPT = `// ==UserScript==
// @name         Demo Script
// @name:de      Demo Skript
// @version      1.4.0
// @match        *://*.example.com/*
// @include      https://news.example.org/*
// @exclude      https://example.com/login*
// @grant        GM_addStyle
// @grant        GM.setValue
// @grant        GM_xmlhttpRequest
// @connect      api.example.net
// @downloadURL  https://example.org/demo.user.js
// ==/UserScript==
console.log('hi');
`;

describe('userscript template', () => {
  test('builds the full page set for the sample userscript', () => {
    const list = pages(sampleContext());
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'install', 'supported-sites', 'permissions', 'changelog', 'privacy', 'terms'],
    );
    const home = list[0];
    assert.equal(home?.format, 'mdx');
    assert.match(home?.body ?? '', /import \{ LinkButton \} from '@astrojs\/starlight\/components';/);
    assert.match(home?.body ?? '', /<LinkButton href=\{"https:\/\/greasyfork\.org\/scripts\/example"\}/);

    const install = list.find(page => page.slug === 'install');
    assert.match(install?.body ?? '', /<Steps>/);
    assert.match(install?.body ?? '', /<Tabs syncKey="userscript-manager">/);
    assert.match(install?.body ?? '', /<TabItem label=\{"Violentmonkey"\}>/);

    const sites = list.find(page => page.slug === 'supported-sites');
    assert.match(sites?.body ?? '', /\| example\.com \|/);
    assert.match(sites?.body ?? '', /\| news\.example\.org \|/);

    const changelog = list.find(page => page.slug === 'changelog');
    assert.match(changelog?.body ?? '', /## 0\.2\.0 \(2026-11-20\)/);

    const privacy = list.find(page => page.slug === 'privacy');
    assert.match(privacy?.body ?? '', /^Last updated: 2026-12-09/);
  });

  test('parses the metadata block and ignores localized keys', () => {
    const meta = parseMetadata(SCRIPT);
    assert.ok(meta);
    assert.equal(meta.name, 'Demo Script');
    assert.equal(meta.version, '1.4.0');
    assert.deepEqual(meta.matches, ['*://*.example.com/*']);
    assert.deepEqual(meta.includes, ['https://news.example.org/*']);
    assert.deepEqual(meta.excludes, ['https://example.com/login*']);
    assert.deepEqual(meta.grants, ['GM_addStyle', 'GM.setValue', 'GM_xmlhttpRequest']);
    assert.deepEqual(meta.connects, ['api.example.net']);
    assert.equal(meta.downloadUrl, 'https://example.org/demo.user.js');
    assert.equal(parseMetadata('console.log(1);'), undefined);
  });

  test('describes match patterns in plain words', () => {
    assert.equal(describeMatch('*://*.example.com/*'), 'All pages on example.com and its subdomains.');
    assert.equal(describeMatch('<all_urls>'), 'Every site.');
    assert.equal(describeMatch('not a pattern'), undefined);
  });

  describe('with a script file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'project-pages-userscript-'));
    after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'demo.user.js'), SCRIPT);

    const project: ProjectConfig = {
      slug: 'demo',
      name: 'Demo Script',
      type: 'userscript',
      repoUrl: 'https://github.com/a/demo',
      summary: 'A demo.',
      legal: {
        lastUpdated: '2026-12-09',
        dataCollected: [],
        dataStored: [],
        dataSent: [],
        retention: 'No data is kept.',
        permissions: [{ name: 'GM_addStyle', reason: 'Adds styles.' }],
      },
    };
    const ctx: TemplateContext = { site: { title: 'T', description: 'D' }, project, repoRoot: dir, projectRoot: dir };

    test('reads the script, uses its download URL and flags policy gaps', () => {
      const list = pages(ctx);
      const home = list[0];
      assert.match(home?.body ?? '', /href=\{"https:\/\/example\.org\/demo\.user\.js"\}/);
      assert.match(home?.body ?? '', /- Version: 1\.4\.0/);

      const sites = list.find(page => page.slug === 'supported-sites');
      assert.match(sites?.body ?? '', /All pages on example\.com and its subdomains\./);
      assert.match(sites?.body ?? '', /## Where it does not run/);

      const permissions = list.find(page => page.slug === 'permissions');
      assert.match(permissions?.body ?? '', /\| `GM_addStyle` \| Adds styles\. \|/);
      assert.match(permissions?.body ?? '', /- `api\.example\.net`/);

      const privacy = list.find(page => page.slug === 'privacy');
      assert.match(privacy?.body ?? '', /:::caution\[Needs review: the policy and the code do not match\]/);
    });

    test('codeMismatches lists missing grants and unlisted hosts', () => {
      const meta = parseMetadata(SCRIPT);
      const issues = codeMismatches(meta, project.legal);
      assert.equal(issues.length, 2);
      assert.match(issues[0] ?? '', /GM\.setValue, GM_xmlhttpRequest/);
      assert.match(issues[1] ?? '', /api\.example\.net/);
    });
  });

  test('rejects unknown details keys', () => {
    const ctx = sampleContext();
    ctx.project = { ...ctx.project, details: { supportedSite: ['x'] } };
    assert.throws(() => pages(ctx), /details\.supportedSite is not a userscript field/);
  });
});
