import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compile } from '@mdx-js/mdx';
import { configPathFor, loadSiteConfig } from '../src/config/load.ts';
import type { ProjectConfig } from '../src/config/types.ts';
import { parseGradle, parseManifest, readAndroidDetails } from '../src/templates/android/details.ts';
import { pages } from '../src/templates/android/index.ts';
import { permissionInfo, shortPermission } from '../src/templates/android/permissions.ts';
import type { PageSpec, TemplateContext } from '../src/templates/types.ts';

const SAMPLE_REPO = fileURLToPath(new URL('../sample', import.meta.url));

function sampleContext(): TemplateContext {
  const config = loadSiteConfig(configPathFor(SAMPLE_REPO));
  const project = config.projects.find(item => item.type === 'android');
  assert.ok(project, 'the sample config has an android project');
  return { site: config.site, project, repoRoot: SAMPLE_REPO, projectRoot: SAMPLE_REPO };
}

function bySlug(list: PageSpec[], slug: string): PageSpec {
  const page = list.find(item => item.slug === slug);
  assert.ok(page, `page "${slug}" exists`);
  return page;
}

async function assertMdxCompiles(list: PageSpec[]): Promise<void> {
  for (const page of list.filter(item => item.format === 'mdx')) {
    await assert.doesNotReject(compile(page.body), `page "${page.slug}" compiles as MDX`);
  }
}

describe('android template with the sample config', () => {
  const ctx = sampleContext();
  const list = pages(ctx);

  test('builds the contract page set in order', () => {
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'download', 'screenshots', 'permissions', 'privacy', 'terms'],
    );
  });

  test('home page is MDX with badges, buttons, steps and page cards', () => {
    const home = bySlug(list, '');
    assert.equal(home.format, 'mdx');
    assert.equal(home.title, 'Step Log');
    assert.match(home.body, /^import \{ [A-Za-z, ]+ \} from '@astrojs\/starlight\/components';/);
    assert.match(home.body, /<Badge text=\{"Android app"\} \/>/);
    assert.match(home.body, /<LinkButton href=\{"\/step-log\/download\/"\} icon="download" iconPlacement="start">/);
    assert.match(home.body, /<Steps>\n\n1\. Get the app from \[Download the APK from GitHub Releases\]/);
    assert.match(home.body, /<LinkCard title=\{"Permissions"\} href=\{"\/step-log\/permissions\/"\}/);
  });

  test('download page has requirements, a button and APK steps', () => {
    const download = bySlug(list, 'download');
    assert.match(download.body, /## Requirements/);
    assert.match(download.body, /<LinkButton href=\{"https:\/\/github\.com\/chirag127\/step-log\/releases"\}/);
    assert.match(download.body, /allow your browser or file app to install unknown apps/);
    assert.doesNotMatch(download.body, /<Tabs>/);
  });

  test('screenshots page shows a notice when there are none', () => {
    const shots = bySlug(list, 'screenshots');
    assert.match(shots.body, /:::note\[No screenshots yet\]/);
    assert.equal(shots.assets, undefined);
  });

  test('permissions page explains each permission and flags the missing manifest', () => {
    const permissions = bySlug(list, 'permissions');
    assert.match(permissions.body, /:::caution\[Needs review\]\nThe app's AndroidManifest\.xml was not read/);
    assert.match(
      permissions.body,
      /\| \[ACTIVITY\\_RECOGNITION\]\(https:\/\/developer\.android\.com\/reference\/android\/Manifest\.permission#ACTIVITY_RECOGNITION\) \| Read your physical activity, such as steps and walking\. \| Android asks you first \| Reads the step sensor\. \|/,
    );
  });

  test('privacy and terms render the given date', () => {
    assert.match(bySlug(list, 'privacy').body, /2026-12-09/);
    assert.match(bySlug(list, 'terms').body, /2026-12-09/);
  });

  test('every MDX page compiles', async () => {
    await assertMdxCompiles(list);
  });
});

describe('android template with a real app folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'project-pages-android-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'app', 'src', 'main'), { recursive: true });
  mkdirSync(join(dir, 'shots'), { recursive: true });
  writeFileSync(
    join(dir, 'app', 'src', 'main', 'AndroidManifest.xml'),
    [
      '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">',
      '  <uses-permission android:name="android.permission.CAMERA" />',
      '  <uses-permission android:name="android.permission.INTERNET"/>',
      '  <!-- <uses-permission android:name="android.permission.READ_SMS" /> -->',
      '  <uses-permission android:name="android.permission.READ_CONTACTS" tools:node="remove" />',
      '  <uses-permission android:name="com.example.CUSTOM" />',
      '</manifest>',
    ].join('\n'),
  );
  writeFileSync(
    join(dir, 'app', 'build.gradle.kts'),
    [
      'android {',
      '  defaultConfig {',
      '    applicationId = "com.example.scan"',
      '    minSdk = 26',
      '    targetSdk = 35',
      '    versionName = "1.4.0"',
      '  }',
      '}',
    ].join('\n'),
  );
  writeFileSync(join(dir, 'shots', 'main.png'), 'png');
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 1.4.0 (2026-12-01)\n\n- Faster scans.\n');

  const project: ProjectConfig = {
    slug: 'scan-app',
    name: 'Scan {App}',
    type: 'android',
    repoUrl: 'https://github.com/a/scan-app',
    summary: 'Scans <codes>.',
    storeLinks: [
      {
        store: 'google-play',
        label: 'Google Play',
        url: 'https://play.google.com/store/apps/details?id=com.example.scan',
      },
      { store: 'f-droid', label: 'F-Droid', url: 'https://f-droid.org/packages/com.example.scan/' },
    ],
    screenshots: [{ src: 'shots/main.png', alt: 'The scan screen with a camera view', caption: 'Scan a code.' }],
    changelogFile: 'CHANGELOG.md',
    legal: {
      lastUpdated: '2026-12-09',
      dataCollected: [],
      dataStored: [],
      dataSent: [],
      retention: 'No data is kept.',
      permissions: [
        { name: 'CAMERA', reason: 'Reads codes with the camera.' },
        { name: 'VIBRATE', reason: 'Buzzes after a scan.' },
      ],
    },
    details: { features: ['Scan codes', { title: 'Offline', description: 'Works with no network.' }] },
  };
  const ctx: TemplateContext = { site: { title: 'S', description: 'D' }, project, repoRoot: dir, projectRoot: dir };
  const list = pages(ctx);

  test('adds the changelog and reads facts from Gradle', () => {
    assert.deepEqual(
      list.map(page => page.slug),
      ['', 'download', 'screenshots', 'permissions', 'changelog', 'privacy', 'terms'],
    );
    const home = bySlug(list, '');
    assert.match(home.body, /<Badge text=\{"Version 1\.4\.0"\} variant="success" \/>/);
    assert.match(home.body, /Needs Android 8\.0 \(API level 26\) or later/);
    assert.match(home.body, /Package name: `com\.example\.scan`/);
    assert.match(home.body, /<Card title=\{"Offline"\} icon="approve-check">\n\nWorks with no network\.\n\n<\/Card>/);
    assert.match(home.body, /Scan \\\{App\\\}/);
  });

  test('download page puts each store in its own tab', () => {
    const download = bySlug(list, 'download');
    assert.match(download.body, /<Tabs>/);
    assert.match(download.body, /<TabItem label=\{"Google Play"\} icon="external">/);
    assert.match(download.body, /<TabItem label=\{"F-Droid"\} icon="external">/);
    assert.match(download.body, /Install the F-Droid app/);
  });

  test('screenshots page is a gallery with alt text and copies the image', () => {
    const shots = bySlug(list, 'screenshots');
    assert.match(shots.body, /<CardGrid>/);
    assert.match(shots.body, /<Card title=\{"Scan a code\."\} icon="seti:image">/);
    assert.match(
      shots.body,
      /<img src=\{"\/scan-app\/screenshots\/1-main\.png"\} alt=\{"The scan screen with a camera view"\}/,
    );
    assert.deepEqual(shots.assets, [{ from: join(dir, 'shots', 'main.png'), to: 'scan-app/screenshots/1-main.png' }]);
  });

  test('permissions page uses the manifest and flags gaps', () => {
    const body = bySlug(list, 'permissions').body;
    assert.match(body, /This list comes from the app's manifest file/);
    assert.match(
      body,
      /\| \[CAMERA\]\([^)]+\) \| Use the camera\. \| Android asks you first \| Reads codes with the camera\. \|/,
    );
    assert.match(
      body,
      /\| \[INTERNET\]\([^)]+\) \| Connect to the internet\. \| Granted when you install \| Needs review \|/,
    );
    assert.match(body, /\| com\.example\.CUSTOM \| Needs review \| Needs review \| Needs review \|/);
    assert.doesNotMatch(body, /READ_SMS|READ_CONTACTS/);
    assert.match(body, /in the project data but not in the manifest: VIBRATE/);
  });

  test('every MDX page compiles', async () => {
    await assertMdxCompiles(list);
  });
});

describe('android helpers', () => {
  test('parseManifest reads package, SDK and version', () => {
    const facts = parseManifest(
      '<manifest package="com.a.b" android:versionName="2.0"><uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34"/></manifest>',
    );
    assert.deepEqual(facts, { packageName: 'com.a.b', minSdk: 24, targetSdk: 34, version: '2.0', permissions: [] });
  });

  test('parseGradle reads Groovy syntax and skips computed values', () => {
    const placeholder = 'versionName "$' + '{v}"';
    const facts = parseGradle(`defaultConfig {\n  applicationId 'com.a.b'\n  minSdkVersion 23\n  ${placeholder}\n}`);
    assert.deepEqual(facts, { packageName: 'com.a.b', minSdk: 23, targetSdk: undefined, version: undefined });
  });

  test('missing store links and legal data produce review notices instead of dropping contract pages', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'project-pages-android-min-'));
    try {
      const project: ProjectConfig = {
        slug: 'bare-app',
        name: 'Bare App',
        type: 'android',
        repoUrl: 'https://github.com/a/bare-app',
        summary: 'A minimal app.',
        install: { commands: [{ label: 'With adb', command: 'adb install bare.apk' }] },
      };
      const list = pages({ site: { title: 'S', description: 'D' }, project, repoRoot: dir, projectRoot: dir });
      assert.deepEqual(
        list.map(page => page.slug),
        ['', 'download', 'screenshots', 'permissions', 'privacy', 'terms'],
      );
      assert.match(bySlug(list, 'download').body, /:::caution\[No download link yet\]/);
      assert.match(bySlug(list, 'download').body, /adb install bare\.apk/);
      assert.match(bySlug(list, 'privacy').body, /:::caution\[Needs review\]/);
      assert.match(bySlug(list, 'terms').body, /:::caution\[Needs review\]/);
      await assertMdxCompiles(list);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('readAndroidDetails rejects unknown fields and bad types', () => {
    assert.throws(() => readAndroidDetails('x', { colour: 'red' }), /details\.colour is not a known field/);
    assert.throws(() => readAndroidDetails('x', { minSdk: '26' }), /details\.minSdk must be a positive integer/);
  });

  test('permission names and facts', () => {
    assert.equal(shortPermission('android.permission.CAMERA'), 'CAMERA');
    assert.equal(permissionInfo('FOREGROUND_SERVICE_LOCATION')?.kind, 'install');
    assert.equal(permissionInfo('com.example.CUSTOM'), undefined);
    assert.equal(permissionInfo('toString'), undefined);
  });
});
