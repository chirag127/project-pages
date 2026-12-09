import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ConfigError, isRepoRelativePath, loadSiteConfig, validateSiteConfig } from '../src/config/load.ts';
import { PROJECT_TYPES } from '../src/config/types.ts';

const SAMPLE = fileURLToPath(new URL('../sample/site.config.json', import.meta.url));

interface MinimalFixture {
  site: Record<string, unknown>;
  projects: [Record<string, unknown>, ...Record<string, unknown>[]];
}

function minimal(): MinimalFixture {
  return {
    site: { title: 'T', description: 'D' },
    projects: [{ slug: 'one', name: 'One', type: 'cli', repoUrl: 'https://github.com/a/one', summary: 'S' }],
  };
}

function issuesOf(data: unknown): string[] {
  try {
    validateSiteConfig(data);
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    return error.issues;
  }
  assert.fail('expected a ConfigError');
}

describe('loadSiteConfig', () => {
  const dir = mkdtempSync(join(tmpdir(), 'project-pages-test-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('loads the sample config, which covers all 8 types', () => {
    const config = loadSiteConfig(SAMPLE);
    const types = new Set(config.projects.map(project => project.type));
    assert.deepEqual([...types].sort(), [...PROJECT_TYPES].sort());
  });

  test('reports a missing file', () => {
    assert.throws(() => loadSiteConfig(join(dir, 'missing.json')), /cannot read file/);
  });

  test('reports invalid JSON', () => {
    const file = join(dir, 'bad.json');
    writeFileSync(file, '{ not json');
    assert.throws(() => loadSiteConfig(file), /invalid JSON/);
  });
});

describe('validateSiteConfig', () => {
  test('accepts a minimal config', () => {
    const config = validateSiteConfig(minimal());
    assert.equal(config.projects[0]?.slug, 'one');
  });

  test('requires site and projects', () => {
    const issues = issuesOf({});
    assert.ok(issues.some(issue => issue.includes("'site'")));
    assert.ok(issues.some(issue => issue.includes("'projects'")));
  });

  test('rejects an unknown type', () => {
    const data = minimal();
    data.projects[0].type = 'desktop';
    assert.ok(issuesOf(data).some(issue => issue.includes('must be one of extension')));
  });

  test('rejects unknown properties', () => {
    const data = minimal();
    data.projects[0].colour = 'red';
    assert.ok(issuesOf(data).some(issue => issue.includes('unknown property "colour"')));
  });

  test('rejects a bad slug', () => {
    const data = minimal();
    data.projects[0].slug = 'Bad Slug';
    assert.ok(issuesOf(data).some(issue => issue.startsWith('/projects/0/slug')));
  });

  test('rejects duplicate slugs', () => {
    const data = minimal();
    data.projects.push({ ...data.projects[0] });
    assert.ok(issuesOf(data).some(issue => issue.includes('used by more than one project')));
  });

  test('rejects an http repo URL', () => {
    const data = minimal();
    data.projects[0].repoUrl = 'http://github.com/a/one';
    assert.ok(issuesOf(data).some(issue => issue.startsWith('/projects/0/repoUrl')));
  });

  test('rejects paths that leave the repo', () => {
    const data = minimal();
    data.projects[0].changelogFile = '../secret.md';
    assert.ok(issuesOf(data).some(issue => issue.includes('changelogFile: must be a repo-relative path')));
  });

  test('reserves the news slug when newsDir is set', () => {
    const data = minimal();
    data.site.newsDir = 'news';
    data.projects[0].slug = 'news';
    assert.ok(issuesOf(data).some(issue => issue.includes('reserved for the news section')));
  });

  test('accepts "needs review" for legal fields', () => {
    const data = minimal();
    data.projects[0].legal = {
      lastUpdated: '2026-12-09',
      dataCollected: 'needs review',
      dataStored: [],
      dataSent: 'needs review',
      retention: 'needs review',
      permissions: [],
    };
    validateSiteConfig(data);
  });

  test('rejects other strings for legal list fields', () => {
    const data = minimal();
    data.projects[0].legal = {
      lastUpdated: '2026-12-09',
      dataCollected: 'nothing',
      dataStored: [],
      dataSent: [],
      retention: 'None.',
      permissions: [],
    };
    assert.ok(issuesOf(data).some(issue => issue.startsWith('/projects/0/legal/dataCollected')));
  });

  test('requires lastUpdated as YYYY-MM-DD', () => {
    const data = minimal();
    data.projects[0].legal = {
      lastUpdated: 'today',
      dataCollected: [],
      dataStored: [],
      dataSent: [],
      retention: 'None.',
      permissions: [],
    };
    assert.ok(issuesOf(data).some(issue => issue.startsWith('/projects/0/legal/lastUpdated')));
  });
});

describe('isRepoRelativePath', () => {
  test('accepts plain relative paths', () => {
    assert.equal(isRepoRelativePath('docs/cli'), true);
    assert.equal(isRepoRelativePath('CHANGELOG.md'), true);
  });

  test('rejects absolute, parent and backslash paths', () => {
    for (const value of ['/etc/x', 'C:/x', '..', 'a/../../b', 'a\\b']) {
      assert.equal(isRepoRelativePath(value), false, value);
    }
  });
});
