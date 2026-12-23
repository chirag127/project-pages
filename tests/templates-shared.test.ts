import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { screenshotsMarkdown } from '../src/templates/shared.ts';
import type { TemplateContext } from '../src/templates/types.ts';

function context(repoRoot: string, sources: string[]): TemplateContext {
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
