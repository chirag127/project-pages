import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';
import type { ProjectConfig } from '../src/config/types.ts';
import { pages } from '../src/templates/plugin/index.ts';
import type { TemplateContext } from '../src/templates/types.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

function sampleContext(): TemplateContext {
  const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
  const project = config.projects.find(item => item.type === 'plugin');
  assert.ok(project, 'the sample config has a plugin project');
  return { site: config.site, project, repoRoot: SAMPLE_REPO, projectRoot: SAMPLE_REPO };
}

describe('plugin template', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'project-pages-plugin-'));
  after(() => rmSync(workDir, { recursive: true, force: true }));

  test('builds the sample page list: home, skills, install, changelog, support', () => {
    const list = pages(sampleContext());
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'skills', 'install', 'changelog', 'support'],
    );
    const [home, skills, install, changelog] = list;
    assert.equal(home?.format, 'mdx');
    assert.match(home?.body ?? '', /<LinkButton href=\{"\/ak-sample-plugin\/install\/"\}/);
    assert.match(home?.body ?? '', /<Card title=\{"Skills"\} icon="puzzle">/);
    assert.match(skills?.body ?? '', /`\/ak-sample:review-code-changes`: Review the current diff\./);
    assert.equal(install?.format, 'mdx');
    assert.match(install?.body ?? '', /<Steps>/);
    assert.match(install?.body ?? '', /claude plugin install ak-sample@agent-plugins/);
    assert.match(changelog?.body ?? '', /releases/);
  });

  test('reads skills, agents, hooks, MCP servers and CHANGELOG.md from the plugin folder', () => {
    const root = join(workDir, 'plugin');
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    mkdirSync(join(root, 'skills', 'fix-lint'), { recursive: true });
    mkdirSync(join(root, 'agents'), { recursive: true });
    mkdirSync(join(root, 'hooks'), { recursive: true });
    writeFileSync(
      join(root, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name: 'ak-demo', version: '1.2.0', mcpServers: { notes: { command: 'node' } } }),
    );
    // Unquoted colon: invalid YAML, read line by line instead.
    writeFileSync(
      join(root, 'skills', 'fix-lint', 'SKILL.md'),
      '---\nname: fix-lint\ndescription: Fix lint errors: one file at a time.\n---\n\nBody\n',
    );
    writeFileSync(join(root, 'agents', 'reviewer.md'), '---\nname: reviewer\ndescription: Reviews a diff.\n---\n');
    writeFileSync(
      join(root, 'hooks', 'hooks.json'),
      JSON.stringify({
        hooks: { PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'x', async: true }] }] },
      }),
    );
    writeFileSync(join(root, 'CHANGELOG.md'), '# Changelog\n\n## 1.2.0\n\n- Added fix-lint.\n');

    const project: ProjectConfig = {
      slug: 'ak-demo',
      name: 'Demo plugin',
      type: 'plugin',
      repoUrl: 'https://github.com/example/demo-agent-plugin',
      summary: 'A demo.',
      path: 'plugin',
      details: {
        marketplace: 'example/agent-plugins',
        skills: [{ name: 'extra-skill', summary: 'Listed in config only.' }],
      },
    };
    const ctx: TemplateContext = {
      site: { title: 'T', description: 'D' },
      project,
      repoRoot: workDir,
      projectRoot: root,
    };
    const list = pages(ctx);
    const bySlug = new Map(list.map(page => [page.slug, page]));

    const skills = bySlug.get('skills')?.body ?? '';
    assert.match(skills, /`\/ak-demo:fix-lint`: Fix lint errors: one file at a time\./);
    assert.match(skills, /`\/ak-demo:extra-skill`: Listed in config only\./);
    assert.match(skills, /`reviewer`: Reviews a diff\./);
    assert.match(skills, /## Hooks/);
    assert.match(skills, /`PostToolUse`: 1 hook on this event\. Matches: Edit\. All run in the background\./);
    assert.match(skills, /## MCP servers/);
    // Hook and server commands are never copied to the page.
    assert.doesNotMatch(skills, /\bnode\b|"x"/);

    const install = bySlug.get('install')?.body ?? '';
    assert.match(install, /<Tabs syncKey="plugin-install">/);
    assert.match(install, /claude plugin marketplace add example\/agent-plugins/);
    assert.match(install, /claude plugin install ak-demo@agent-plugins/);
    assert.match(install, /This plugin runs programs/);

    assert.match(bySlug.get('')?.body ?? '', /Version: 1\.2\.0\./);
    assert.match(bySlug.get('changelog')?.body ?? '', /^## 1\.2\.0/);
  });

  test('rejects a wrong details shape', () => {
    const ctx = sampleContext();
    ctx.project = { ...ctx.project, details: { skills: 'not a list' } };
    assert.throws(() => pages(ctx), /details\.skills must be a list/);
  });
});
