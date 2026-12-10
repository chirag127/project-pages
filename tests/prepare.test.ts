import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareSite } from '../src/build/site.ts';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

describe('prepareSite', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'project-pages-prep-'));
  const outDir = join(workDir, 'dist');
  after(() => rmSync(workDir, { recursive: true, force: true }));

  test('prepares the sample repo with all 8 projects, news and robots.txt', async () => {
    const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
    const prepared = await prepareSite({ config, repoRoot: SAMPLE_REPO, workDir, outDir });

    assert.equal(prepared.projects.length, 8);
    assert.equal(prepared.hasNews, true);
    assert.equal(existsSync(join(workDir, 'src', 'content', 'docs', 'index.mdx')), true);
    assert.equal(existsSync(join(workDir, 'src', 'content', 'docs', 'news', '2026-12-09-sample-site.md')), true);
    assert.equal(existsSync(join(workDir, 'src', 'content', 'docs', 'repo-sweep', 'docs', 'getting-started.md')), true);
    assert.equal(existsSync(join(workDir, 'src', 'content', 'docs', 'tab-tidy', 'privacy.md')), true);

    const robots = readFileSync(join(workDir, 'public', 'robots.txt'), 'utf8');
    assert.match(robots, /Allow: \//);
    assert.match(robots, /Sitemap: https:\/\/project-pages-sample\.pages\.dev\/sitemap-index\.xml/);

    const unitCalc = prepared.projects.find(project => project.slug === 'unit-calc');
    assert.deepEqual(unitCalc?.needsReview, ['dataSent']);

    assert.equal(existsSync(join(workDir, 'src', 'styles', 'clear-paper.css')), false);
    assert.equal(existsSync(join(workDir, 'src', 'components', 'overrides', 'ThemeProvider.astro')), false);
    assert.equal(existsSync(join(workDir, 'src', 'components', 'overrides', 'ThemeSelect.astro')), false);
    const projectIndexCss = readFileSync(join(workDir, 'src', 'styles', 'project-index.css'), 'utf8');
    assert.doesNotMatch(projectIndexCss, /--cp-/);
  });
});
