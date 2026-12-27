import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';
import type { InstallCommand, ProjectConfig } from '../src/config/types.ts';
import { pages } from '../src/templates/cli/index.ts';
import { codeBlock, inlineCode, jsxString, latestRelease } from '../src/templates/cli/mdx.ts';
import type { PageSpec, TemplateContext } from '../src/templates/types.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

function sampleContext(): TemplateContext {
  const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
  const project = config.projects.find(item => item.type === 'cli');
  assert.ok(project, 'the sample config has a cli project');
  return { site: config.site, project, repoRoot: SAMPLE_REPO, projectRoot: SAMPLE_REPO };
}

function byslug(list: PageSpec[], slug: string): PageSpec {
  const page = list.find(item => item.slug === slug);
  assert.ok(page, `page "${slug}" exists`);
  return page;
}

describe('cli template with the sample config', () => {
  const ctx = sampleContext();
  const list = pages(ctx);

  test('builds the contract page set in order', () => {
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'install', 'commands', 'docs', 'docs/getting-started', 'changelog'],
    );
  });

  test('home page is MDX with buttons, cards, steps and the latest release', () => {
    const home = byslug(list, '');
    assert.equal(home.format, 'mdx');
    assert.equal(home.title, 'repo-sweep');
    assert.match(home.body, /^import \{ [A-Za-z, ]+ \} from '@astrojs\/starlight\/components';/);
    for (const name of ['Badge', 'Card', 'CardGrid', 'LinkButton', 'LinkCard', 'Steps']) {
      assert.match(home.body.split('\n')[0] ?? '', new RegExp(`\\b${name}\\b`), name);
    }
    assert.match(home.body, /<Badge text=\{"Latest release: 2\.0\.0 \(2026-12-05\)"\}/);
    assert.match(home.body, /<LinkButton href=\{"\/repo-sweep\/install\/"\}/);
    assert.match(home.body, /<Card title=\{"scan"\} icon="rocket">/);
    assert.match(home.body, /<Steps>\n\n1\. Install repo-sweep:\n\n {3}```sh\n {3}npm install -g repo-sweep\n {3}```/);
    assert.match(home.body, /<LinkCard title=\{"Getting started"\} href=\{"\/repo-sweep\/docs\/getting-started\/"\}/);
  });

  test('install page shows the command and next steps', () => {
    const install = byslug(list, 'install');
    assert.match(install.body, /With npm:\n\n```sh\nnpm install -g repo-sweep\n```/);
    assert.match(install.body, /\[Commands reference\]\(\/repo-sweep\/commands\/\)/);
  });

  test('commands page lists every command', () => {
    const commands = byslug(list, 'commands');
    assert.equal(commands.format ?? 'md', 'md');
    assert.match(commands.body, /\| scan \| Scan a repo and print a report\. \|/);
    assert.match(commands.body, /^## scan$/m);
  });

  test('docs landing links each docs page and changelog renders the file', () => {
    assert.match(byslug(list, 'docs').body, /<LinkCard title=\{"Getting started"\}/);
    const changelog = byslug(list, 'changelog');
    assert.match(changelog.body, /## 2\.0\.0 \(2026-12-05\)/);
    assert.doesNotMatch(changelog.body, /^# Changelog/m);
  });
});

describe('cli template with full details', () => {
  const dir = mkdtempSync(join(tmpdir(), 'project-pages-cli-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: '@scope/tool', bin: { tool: 'bin/tool.js', t2: 'bin/t2.js' }, engines: { node: '>=24' } }),
  );

  function contextWith(extra: Partial<ProjectConfig>): TemplateContext {
    const project: ProjectConfig = {
      slug: 'tool',
      name: 'Tool <X>',
      type: 'cli',
      repoUrl: 'https://github.com/a/tool',
      summary: 'Does {things}.',
      ...extra,
    };
    return { site: { title: 'T', description: 'D' }, project, repoRoot: dir, projectRoot: dir };
  }

  test('reads bin and Node version from package.json and uses tabs for several installs', () => {
    const list = pages(
      contextWith({
        install: {
          commands: [{ label: 'npm', command: 'npm install -g @scope/tool' }, { command: 'brew install tool' }],
        },
        details: {
          checkCommand: 'tool --version',
          features: ['Fast', { title: 'Safe <b>', description: 'No {writes}.' }],
          globalOptions: [{ flag: '--json', description: 'Print JSON.' }],
          commands: [
            {
              name: 'run',
              summary: 'Run it.',
              options: [{ flag: '-a|--all', description: 'Everything.' }],
              examples: [{ command: 'tool run --all', description: 'Run everything.' }],
            },
          ],
        },
      }),
    );
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'install', 'commands', 'docs', 'changelog'],
    );
    const install = byslug(list, 'install');
    assert.equal(install.format, 'mdx');
    assert.match(install.body, /:::note\[Before you start\]\n- Node\.js &gt;=24\n:::/);
    assert.match(
      install.body,
      /## Next steps\n\n- \[Commands reference\]\(\/tool\/commands\/\)\n- \[Report an install problem\]/,
    );
    assert.match(install.body, /<Tabs syncKey="install-method">/);
    assert.match(install.body, /<TabItem label=\{"brew"\} icon="homebrew">/);
    assert.match(install.body, /`tool`, `t2`/);
    assert.match(install.body, /2\. Run this command:\n\n {3}```sh\n {3}tool --version/);

    const home = byslug(list, '');
    assert.match(home.body, /Does \\\{things\\\}\./);
    assert.match(home.body, /<Card title=\{"Safe &lt;b\\u003e"\}|<Card title=\{"Safe &lt;b&gt;"\}/);
    assert.match(home.body, /Run everything\.\n\n {3}```sh\n {3}tool run --all/);

    const commands = byslug(list, 'commands');
    assert.match(commands.body, /\| tool run \| Run it\. \|/);
    assert.match(commands.body, /\| `--json` \| Print JSON\. \|/);
    assert.match(commands.body, /\| `-a\\\|--all` \| Everything\. \|/);
    assert.match(commands.body, /Usage:\n\n```sh\ntool run\n```/);

    assert.match(byslug(list, 'changelog').body, /\(https:\/\/github\.com\/a\/tool\/releases\)/);
  });

  test('falls back to the README when nothing is configured', () => {
    const list = pages(contextWith({}));
    assert.match(byslug(list, 'install').body, /Install steps are not listed yet/);
    assert.match(byslug(list, 'commands').body, /No commands are listed yet/);
    assert.match(byslug(list, 'docs').body, /\(https:\/\/github\.com\/a\/tool#readme\)/);
  });

  test('home page does not crash when an install command has no command', () => {
    const list = pages(contextWith({ install: { commands: [{ label: 'Noop' } as InstallCommand] } }));
    assert.match(byslug(list, '').body, /with \[the install guide\]/);
  });

  test('install page does not crash when an install command has no command', () => {
    const list = pages(contextWith({ install: { commands: [{ label: 'Noop' } as InstallCommand] } }));
    assert.match(byslug(list, 'install').body, /Install steps are not listed yet/);
  });

  test('install page skips command entries with no command', () => {
    const list = pages(
      contextWith({
        install: {
          commands: [{ label: 'A' } as InstallCommand, { command: 'npm install -g @scope/tool', label: 'npm' }],
        },
      }),
    );
    const install = byslug(list, 'install');
    assert.match(install.body, /npm install -g @scope\/tool/);
    assert.doesNotMatch(install.body, /Noop/);
  });

  test('rejects bad details with the field path', () => {
    assert.throws(
      () => pages(contextWith({ details: { comands: [] } })),
      /tool: details\.comands is not a known field/,
    );
    assert.throws(
      () => pages(contextWith({ details: { commands: [{ name: 'x' }] } })),
      /details\.commands\[0\]\.summary must be a non-empty string/,
    );
    assert.throws(
      () =>
        pages(
          contextWith({
            details: {
              commands: [
                { name: 'x', summary: 'a' },
                { name: 'x', summary: 'b' },
              ],
            },
          }),
        ),
      /"x" is listed twice/,
    );
    assert.throws(() => pages(contextWith({ details: { bin: 'two words' } })), /single command name/);
  });

  test('adds privacy and terms when legal data is set', () => {
    const list = pages(
      contextWith({
        legal: {
          lastUpdated: '2026-12-09',
          dataCollected: [],
          dataStored: [],
          dataSent: [],
          retention: 'No data is kept.',
          permissions: [],
        },
      }),
    );
    assert.deepEqual(
      list.slice(-2).map(page => page.slug),
      ['privacy', 'terms'],
    );
  });
});

describe('cli mdx helpers', () => {
  test('jsxString hides braces and angle brackets from MDX', () => {
    assert.equal(jsxString('a{b}<c>'), '{"a\\u007bb\\u007d\\u003cc\\u003e"}');
  });

  test('codeBlock uses a longer fence than any backtick run', () => {
    assert.equal(codeBlock('echo ```x```'), '````sh\necho ```x```\n````');
  });

  test('inlineCode escapes pipes for tables', () => {
    assert.equal(inlineCode('a|b'), '`a\\|b`');
  });

  test('latestRelease reads the first level-2 heading', () => {
    assert.equal(latestRelease('# Changelog\n\n## [1.2.0](https://x) (2026-01-01)\n\n## 1.1.0'), '1.2.0 (2026-01-01)');
    assert.equal(latestRelease('# Changelog\n\nNothing yet.'), undefined);
  });
});
