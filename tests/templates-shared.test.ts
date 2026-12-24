import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { docsPages, readRepoFile, resolveInRepo, screenshotsMarkdown } from '../src/templates/shared.ts';
import type { TemplateContext } from '../src/templates/types.ts';

function context(repoRoot: string, sources: string[] = []): TemplateContext {
  return {
    site: { title: 'Test site', description: 'Screenshots', base: '/preview/site/' },
    project: {
      slug: 'sample-project',
      name: 'Sample project',
      type: 'data',
      repoUrl: 'https://example.invalid/repo',
      summary: 'Screenshot fixtures',
      screenshots: sources.map(src => ({ src, alt: 'A screenshot', caption: 'The caption' })),
    },
    repoRoot,
    projectRoot: repoRoot,
  };
}

function fileLink(t: TestContext, target: string, path: string): boolean {
  try {
    symlinkSync(target, path, 'file');
    return true;
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    t.skip('Windows file symlinks require privileges unavailable on this host');
    return false;
  }
}

function docsFixture(t: TestContext): { ctx: TemplateContext; repo: string; outside: string } {
  const fixture = mkdtempSync(join(tmpdir(), 'project-pages-containment-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const repo = join(fixture, 'repo');
  const outside = join(fixture, 'outside');
  mkdirSync(join(repo, 'docs'), { recursive: true });
  mkdirSync(outside);
  const ctx = context(repo);
  ctx.project.docsDir = 'docs';
  return { ctx, repo, outside };
}

test('ordinary internal docs retain their paths, frontmatter and content', t => {
  const { ctx, repo } = docsFixture(t);
  mkdirSync(join(repo, 'docs', 'guide'));
  const file = join(repo, 'docs', 'guide', 'page.md');
  writeFileSync(file, '---\ntitle: Inside\ndescription: Internal guide\n---\nInternal body.\n');

  const pages = docsPages(ctx);

  assert.deepEqual(
    pages.map(page => ({ slug: page.slug, title: page.title, body: page.body, sourceFile: page.sourceFile })),
    [{ slug: 'docs/guide/page', title: 'Inside', body: 'Internal body.\n', sourceFile: file }],
  );
  assert.equal(pages[0]?.description, 'Internal guide');
  assert.equal(readRepoFile(ctx, 'missing/page.md'), undefined);
});

test('dot-prefixed names stay inside the repo but parent traversal is rejected', t => {
  const { ctx, repo } = docsFixture(t);
  mkdirSync(join(repo, '..notes'));
  const file = join(repo, '..notes', 'page.md');
  writeFileSync(file, '# Notes\n\nInside the repo.\n');

  assert.equal(resolveInRepo(repo, '..notes/page.md'), file);
  assert.equal(readRepoFile(ctx, '..notes/page.md'), '# Notes\n\nInside the repo.\n');
  ctx.project.docsDir = '..notes';
  assert.deepEqual(
    docsPages(ctx).map(page => page.slug),
    ['docs/page'],
  );
  assert.throws(() => resolveInRepo(repo, '../page.md'), /Path leaves the repo/);
  assert.throws(() => resolveInRepo(repo, '..'), /Path leaves the repo/);
});

test('docs reject an external directory link before following its Markdown files', t => {
  const { ctx, repo, outside } = docsFixture(t);
  writeFileSync(join(outside, 'private.md'), '# Synthetic external document\n');
  symlinkSync(outside, join(repo, 'docs', 'external'), 'junction');

  assert.throws(() => docsPages(ctx), /Path leaves the repo/);
  assert.throws(() => resolveInRepo(repo, 'docs/external/missing.md'), /Path leaves the repo/);
  ctx.project.docsDir = 'docs/external';
  assert.throws(() => docsPages(ctx), /Path leaves the repo/);
});

test('docs and direct reads reject an external Markdown-file link', t => {
  const { ctx, repo, outside } = docsFixture(t);
  const external = join(outside, 'private.md');
  writeFileSync(external, '# Synthetic external document\n');
  if (!fileLink(t, external, join(repo, 'docs', 'linked.md'))) return;

  assert.throws(() => docsPages(ctx), /Path leaves the repo/);
  assert.throws(() => readRepoFile(ctx, 'docs/linked.md'), /Path leaves the repo/);
});

test('internal directory links preserve their public paths', t => {
  const { ctx, repo } = docsFixture(t);
  mkdirSync(join(repo, 'notes'));
  const file = join(repo, 'notes', 'page.md');
  writeFileSync(file, '# Internal note\n\nSafe linked content.\n');
  symlinkSync(join(repo, 'notes'), join(repo, 'docs', 'guide'), 'junction');

  assert.deepEqual(
    docsPages(ctx).map(page => ({ slug: page.slug, body: page.body })),
    [{ slug: 'docs/guide/page', body: 'Safe linked content.\n' }],
  );
});

test('internal Markdown-file links preserve their public paths', t => {
  const { ctx, repo } = docsFixture(t);
  mkdirSync(join(repo, 'notes'));
  const file = join(repo, 'notes', 'page.md');
  writeFileSync(file, '# Internal note\n\nSafe linked content.\n');
  if (!fileLink(t, file, join(repo, 'docs', 'linked.md'))) return;

  assert.deepEqual(
    docsPages(ctx).map(page => ({ slug: page.slug, body: page.body })),
    [{ slug: 'docs/linked', body: 'Safe linked content.\n' }],
  );
});

test('an internal directory cycle is rejected within a bounded walk', t => {
  const { ctx, repo } = docsFixture(t);
  const docs = join(repo, 'docs');
  writeFileSync(join(docs, 'page.md'), '# Internal note\n');
  symlinkSync(docs, join(docs, 'back'), 'junction');
  const moduleUrl = new URL('../src/templates/shared.ts', import.meta.url).href;
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import assert from 'node:assert/strict';
       import { docsPages } from ${JSON.stringify(moduleUrl)};
       assert.throws(() => docsPages(${JSON.stringify(ctx)}), /Directory cycle/);`,
    ],
    { encoding: 'utf8', timeout: 5000 },
  );

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('local screenshot URLs encode filename segments while copied names stay literal', t => {
  const repo = mkdtempSync(join(tmpdir(), 'project-pages-screenshots-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  mkdirSync(join(repo, 'shots'));
  const filename = 'café 100%23 #detail.png';
  const from = join(repo, 'shots', filename);
  writeFileSync(from, 'synthetic screenshot');

  const result = screenshotsMarkdown(context(repo, [`shots/${filename}`]));

  assert.equal(
    result.body,
    '![A screenshot](/preview/site/sample-project/screenshots/1-caf%C3%A9%20100%2523%20%23detail.png)\n\nThe caption',
  );
  assert.deepEqual(result.assets, [{ from, to: `sample-project/screenshots/1-${filename}` }]);
  const asset = result.assets[0];
  assert.ok(asset);
  assert.equal(readFileSync(asset.from, 'utf8'), 'synthetic screenshot');
});

test('local screenshot question marks remain filename data rather than URL queries', () => {
  // Windows cannot create a filename containing "?"; rendering does not read the source file.
  const result = screenshotsMarkdown(context(tmpdir(), ['shots/view?mode=wide.png']));

  assert.equal(
    result.body,
    '![A screenshot](/preview/site/sample-project/screenshots/1-view%3Fmode%3Dwide.png)\n\nThe caption',
  );
  assert.equal(result.assets[0]?.to, 'sample-project/screenshots/1-view?mode=wide.png');
});

test('escaped remote screenshot URLs retain escapes, query strings and fragments', () => {
  const src = 'https://example.invalid/shots/caf%C3%A9%20%23detail.png?width=200&label=a%20b#preview';
  const result = screenshotsMarkdown(context(tmpdir(), [src]));

  assert.equal(result.body, `![A screenshot](${src})\n\nThe caption`);
  assert.deepEqual(result.assets, []);
});
