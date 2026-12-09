import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';
import type { ProjectConfig } from '../src/config/types.ts';
import { abpSubscribeHref, countRules, pages, readDetails } from '../src/templates/data/index.ts';
import type { PageSpec, TemplateContext } from '../src/templates/types.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

function contextFor(project: ProjectConfig, repoRoot: string): TemplateContext {
  const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
  return { site: config.site, project, repoRoot, projectRoot: project.path ? join(repoRoot, project.path) : repoRoot };
}

function page(list: PageSpec[], slug: string): PageSpec {
  const found = list.find(item => item.slug === slug);
  assert.ok(found, `page "${slug}" exists`);
  return found;
}

describe('data template', () => {
  test('builds the sample config page list for data projects', () => {
    const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
    const dataProjects = config.projects.filter(project => project.type === 'data');
    assert.ok(dataProjects.length > 0);

    for (const project of dataProjects) {
      const list = pages(contextFor(project, SAMPLE_REPO));
      assert.deepEqual(
        list.map(item => item.slug),
        ['', 'subscribe', 'stats', 'license', 'changelog'],
      );
      assert.equal(list[0]?.format, 'mdx');

      const subscribe = page(list, 'subscribe');
      assert.match(subscribe.body, /<Tabs>/);
      assert.match(subscribe.body, /<TabItem label=\{"uBlock Origin"\}>/);
      assert.match(subscribe.body, /<Steps>/);
      assert.match(subscribe.body, /abp:subscribe\?location=https%3A%2F%2Fraw\.githubusercontent\.com/);

      assert.match(page(list, 'stats').body, /No stats yet/);
      assert.match(page(list, 'license').body, /:::caution\[Needs review\]/);
      assert.match(page(list, 'changelog').body, /## 2026-12-08/);
      assert.match(list[0]?.body ?? '', /<Aside type="tip" title="Latest update">/);
      assert.match(list[0]?.body ?? '', /<LinkCard title="Subscribe" href=\{"\/quiet-web-list\/subscribe\/"\}/);
    }
  });

  describe('with list files, a license and screenshots', () => {
    const repo = mkdtempSync(join(tmpdir(), 'project-pages-data-'));
    after(() => rmSync(repo, { recursive: true, force: true }));
    mkdirSync(join(repo, 'lists'), { recursive: true });
    writeFileSync(
      join(repo, 'lists', 'main.txt'),
      [
        '[Adblock Plus 2.0]',
        '! Title: Main',
        '! Version: 2026.12.09',
        '! Last modified: 2026-12-09',
        '! Expires: 4 days',
        '||ads.example.com^',
        '||track.example.net^$third-party',
        'example.com##.cookie-banner',
        'example.org#@#.newsletter',
        '',
      ].join('\n'),
    );
    writeFileSync(join(repo, 'lists', 'hosts.txt'), '# hosts\n0.0.0.0 a.example\n0.0.0.0 b.example c.example\n\n');
    writeFileSync(join(repo, 'LICENSE'), 'CC0 1.0 Universal\n');
    writeFileSync(join(repo, 'shot.png'), 'png');

    const project: ProjectConfig = {
      slug: 'multi-list',
      name: 'Multi <List>',
      type: 'data',
      repoUrl: 'https://github.com/a/multi-list',
      summary: 'Two lists.',
      license: 'CC0-1.0',
      screenshots: [{ src: 'shot.png', alt: 'The list in uBlock Origin' }],
      details: {
        lists: [
          { name: 'Main', url: 'https://example.com/main.txt', file: 'lists/main.txt' },
          { name: 'Hosts', url: 'https://example.com/hosts.txt', file: 'lists/hosts.txt', format: 'hosts' },
        ],
        stats: [{ label: 'Sites tested', value: 120 }],
      },
    };
    const ctx = contextFor(project, repo);

    test('counts rules and reads list headers', () => {
      const stats = page(pages(ctx), 'stats').body;
      assert.match(stats, /\*\*4\*\* rules/);
      assert.match(stats, /2 network rules and 2 cosmetic rules\./);
      assert.match(stats, /\*\*3\*\* domains/);
      assert.match(stats, /<Card title=\{"Sites tested"\} icon="analytics">/);
      assert.match(stats, /\| Main \| Adblock filter list \| 4 rules \| 2026\.12\.09 \| 2026-12-09 \| 4 days \|/);
    });

    test('renders one section per list and host instructions for hosts files', () => {
      const subscribe = page(pages(ctx), 'subscribe').body;
      assert.match(subscribe, /## Main/);
      assert.match(subscribe, /## Hosts/);
      assert.match(subscribe, /<TabItem label=\{"Pi-hole"\}>/);
    });

    test('license page shows the license name and file text', () => {
      const license = page(pages(ctx), 'license').body;
      assert.match(license, /under the CC0-1\.0 license/);
      assert.match(license, /CC0 1\.0 Universal/);
    });

    test('home page copies screenshots with alt text and escapes the name', () => {
      const home = pages(ctx)[0];
      assert.ok(home);
      assert.match(home.body, /!\[The list in uBlock Origin\]\(\/multi-list\/screenshots\/1-shot\.png\)/);
      assert.equal(home.assets?.[0]?.to, 'multi-list/screenshots/1-shot.png');
      assert.equal(home.title, 'Multi <List>');
    });

    test('rejects bad details', () => {
      const bad = { ...project, details: { lists: [{ name: 'X', url: 'http://insecure.example' }] } };
      assert.throws(() => readDetails(contextFor(bad, repo)), /lists\[0\]\.url must be an https URL/);
      const badFormat = { ...project, details: { lists: [{ name: 'X', url: 'https://a.example', format: 'csv' }] } };
      assert.throws(() => readDetails(contextFor(badFormat, repo)), /format must be one of/);
    });
  });

  test('countRules handles plain files and the subscribe link encodes the title', () => {
    assert.equal(countRules('a\n\nb\n', 'other').count, 2);
    assert.equal(
      abpSubscribeHref({ name: 'A & B', url: 'https://x.example/l.txt', format: 'adblock' }),
      'abp:subscribe?location=https%3A%2F%2Fx.example%2Fl.txt&title=A%20%26%20B',
    );
  });
});
