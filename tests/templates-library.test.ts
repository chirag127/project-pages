import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compile } from '@mdx-js/mdx';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';
import type { ProjectConfig } from '../src/config/types.ts';
import { entryPoints, importSpecifier, parseDetails } from '../src/templates/library/details.ts';
import { pages } from '../src/templates/library/index.ts';
import type { PageSpec, TemplateContext } from '../src/templates/types.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

function sampleContext(): TemplateContext {
  const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
  const project = config.projects.find(item => item.type === 'library');
  assert.ok(project, 'the sample config has a library project');
  return { site: config.site, project, repoRoot: SAMPLE_REPO, projectRoot: SAMPLE_REPO };
}

function bySlug(list: PageSpec[], slug: string): PageSpec {
  const page = list.find(item => item.slug === slug);
  assert.ok(page, `page "${slug}" exists`);
  return page;
}

/** Compile every page body with the MDX compiler Astro uses, so a bad body fails here, not in the build. */
async function assertCompiles(list: PageSpec[]): Promise<void> {
  for (const page of list) {
    await assert.doesNotReject(
      compile(page.body, { format: page.format === 'mdx' ? 'mdx' : 'md' }),
      `page "${page.slug}"`,
    );
  }
}

describe('library template with the sample config', () => {
  const list = pages(sampleContext());

  test('builds the contract page set: home, API, examples, changelog', () => {
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'api', 'examples', 'changelog'],
    );
    assert.equal(list[0]?.label, 'Overview');
    assert.equal(bySlug(list, 'api').label, 'API');
  });

  test('home page has link buttons, install tabs, steps and link cards', () => {
    const home = bySlug(list, '');
    assert.equal(home.format, 'mdx');
    assert.match(home.body, /^import \{ [A-Za-z, ]+ \} from '@astrojs\/starlight\/components';/);
    assert.match(
      home.body,
      /<LinkButton href=\{"\/tiny-result\/api\/"\} icon="right-arrow">Read the API<\/LinkButton>/,
    );
    assert.match(
      home.body,
      /<LinkButton href=\{"https:\/\/www\.npmjs\.com\/package\/tiny-result"\} variant="secondary" icon="npm">/,
    );
    assert.match(home.body, /<Tabs syncKey="package-manager">/);
    assert.match(home.body, /<TabItem label=\{"npm"\} icon="npm">/);
    assert.match(home.body, /pnpm add tiny-result/);
    assert.match(home.body, /yarn add tiny-result/);
    assert.match(home.body, /bun add tiny-result/);
    assert.match(home.body, /<Steps>/);
    assert.match(home.body, /<LinkCard title=\{"API reference"\}/);
    assert.match(home.body, /\(https:\/\/github\.com\/chirag127\/tiny-result\/issues\)/);
  });

  test('API and examples pages say when nothing is written yet', () => {
    assert.match(bySlug(list, 'api').body, /<Aside type="note" title="Reference not written yet">/);
    assert.match(bySlug(list, 'examples').body, /<Aside type="note" title="No examples yet">/);
  });

  test('changelog page without a file links to GitHub releases', () => {
    const changelog = bySlug(list, 'changelog');
    assert.match(changelog.body, /:::note\[No changelog file yet\]/);
    assert.match(changelog.body, /\(https:\/\/github\.com\/chirag127\/tiny-result\/releases\)/);
  });

  test('every page compiles as MDX or Markdown', async () => {
    await assertCompiles(list);
  });
});

describe('library template with package.json, API, examples and changelog', () => {
  const repo = mkdtempSync(join(tmpdir(), 'project-pages-library-'));
  after(() => rmSync(repo, { recursive: true, force: true }));

  mkdirSync(join(repo, 'packages', 'kit', 'examples'), { recursive: true });
  writeFileSync(
    join(repo, 'packages', 'kit', 'package.json'),
    JSON.stringify({
      name: '@demo/kit',
      version: '1.2.0',
      license: 'MIT',
      engines: { node: '>=24' },
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' }, './utils': './dist/utils.js' },
    }),
  );
  writeFileSync(join(repo, 'packages', 'kit', 'examples', 'basic-use.ts'), "import { ok } from '@demo/kit';\nok(1);\n");
  writeFileSync(
    join(repo, 'CHANGELOG.md'),
    '# Changelog\n\n## [1.2.0](https://x.test) (2026-12-01)\n\n- Added `map`.\n',
  );

  const project: ProjectConfig = {
    slug: 'kit',
    name: 'Kit <Demo>',
    type: 'library',
    repoUrl: 'https://github.com/demo/kit',
    summary: 'Tools for {braces} and <tags>.',
    path: 'packages/kit',
    changelogFile: 'CHANGELOG.md',
    install: { commands: [{ label: 'With npm', command: 'npm install @demo/kit' }] },
    details: {
      features: [{ title: 'Typed <results>', summary: 'No {any} anywhere.' }, { title: 'Small' }],
      quickStart: "import { ok } from '@demo/kit';\nconst r = ok(1);",
      api: [
        {
          name: 'ok',
          kind: 'function',
          group: 'Constructors',
          signature: 'function ok<T>(value: T): Result<T, never>',
          summary: 'Wraps a value in a success result.',
          params: [{ name: 'value', type: 'T | undefined', summary: 'The value to wrap.' }],
          returns: 'A Result that holds the value.',
          example: 'ok(1)',
        },
        {
          name: 'unwrapOr',
          since: '1.1.0',
          deprecated: 'Use `match` instead.',
          summary: 'Returns the value or a default.',
        },
      ],
      examples: [{ title: 'Inline example', code: 'const x = ok(2);' }],
      examplesDir: 'packages/kit/examples',
    },
  };
  const ctx: TemplateContext = {
    site: { title: 'Demo', description: 'Demo site' },
    project,
    repoRoot: repo,
    projectRoot: join(repo, 'packages', 'kit'),
  };
  const list = pages(ctx);

  test('home shows facts from package.json and the changelog', () => {
    const home = bySlug(list, '');
    assert.match(home.body, /\| Package \| `@demo\/kit` \|/);
    assert.match(home.body, /\| Version in source \| 1\.2\.0 \|/);
    assert.match(home.body, /\| Latest release \| 1\.2\.0 \(2026-12-01\)/);
    assert.match(home.body, /\| TypeScript types \| Included \|/);
    assert.match(home.body, /\| Requires \| Node\.js &gt;=24 \|/);
    assert.match(home.body, /<Card title=\{"Typed &lt;results&gt;"\} icon="approve-check">/);
    assert.match(home.body, /No \\\{any\\\} anywhere\./);
  });

  test('API page lists entry points and grouped entries with badges', () => {
    const api = bySlug(list, 'api');
    assert.equal(api.format, 'mdx');
    assert.match(api.body, /\| `@demo\/kit` \| `types: \.\/dist\/index\.d\.ts; import: \.\/dist\/index\.js` \|/);
    assert.match(api.body, /\| `@demo\/kit\/utils` \| `\.\/dist\/utils\.js` \|/);
    assert.match(api.body, /## Constructors/);
    assert.match(api.body, /## Other exports/);
    assert.match(api.body, /<Badge text=\{"function"\} variant="note" \/>/);
    assert.match(api.body, /<Badge text="Deprecated" variant="caution" \/>/);
    assert.match(api.body, /\| `value` \| `T \\\| undefined` \| The value to wrap\. \|/);
  });

  test('examples page has config examples and files from examplesDir', () => {
    const examples = bySlug(list, 'examples');
    assert.match(examples.body, /## Inline example/);
    assert.match(examples.body, /## Basic use/);
    assert.match(examples.body, /```ts title="basic-use\.ts"/);
  });

  test('changelog shows the latest release in a tip aside', () => {
    const changelog = bySlug(list, 'changelog');
    assert.match(changelog.body, /^:::tip\[Latest release\]\n1\.2\.0 \(2026-12-01\)\n:::/);
    assert.match(changelog.body, /- Added `map`\./);
  });

  test('every page compiles as MDX or Markdown', async () => {
    await assertCompiles(list);
  });
});

describe('library details validation', () => {
  test('rejects unknown fields and examples without code', () => {
    assert.throws(() => parseDetails('x', { apiDocs: [] }), /details\.apiDocs is not a known field/);
    assert.throws(() => parseDetails('x', { examples: [{ title: 'T' }] }), /needs exactly one of code or file/);
    assert.throws(() => parseDetails('x', { apiFile: '../api.md' }), /must be a repo-relative path/);
    assert.throws(() => parseDetails('x', { api: [], apiFile: 'api.md' }), /cannot be used together/);
  });

  test('entry points fall back to main and build subpath specifiers', () => {
    assert.deepEqual(entryPoints({ file: 'p', main: './index.js', engines: {} }), [
      { subpath: '.', target: './index.js' },
    ]);
    assert.equal(importSpecifier('pkg', './utils'), 'pkg/utils');
    assert.equal(importSpecifier('pkg', '.'), 'pkg');
  });
});
