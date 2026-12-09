import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LegalData, ProjectConfig } from '../src/config/types.ts';
import { contactUrl, fieldsNeedingReview, renderPrivacy, renderTerms } from '../src/legal/render.ts';

const project: ProjectConfig = {
  slug: 'demo',
  name: 'Demo <App>',
  type: 'extension',
  repoUrl: 'https://github.com/a/demo/',
  summary: 'S',
};

const legal: LegalData = {
  lastUpdated: '2026-12-09',
  dataCollected: [],
  dataStored: [{ data: 'Settings', location: 'Sync storage' }],
  dataSent: 'needs review',
  retention: 'Until you uninstall.',
  permissions: [{ name: 'tabs', reason: 'Reads tab URLs.' }],
};

describe('legal render', () => {
  test('contact defaults to the GitHub issues URL', () => {
    assert.equal(contactUrl(project), 'https://github.com/a/demo/issues');
  });

  test('privacy shows the given date, never a computed one', () => {
    assert.match(renderPrivacy(project, legal), /^Last updated: 2026-12-09/);
  });

  test('privacy marks review fields and lists real data', () => {
    const text = renderPrivacy(project, legal);
    assert.match(text, /:::caution\[Needs review\]/);
    assert.match(text, /\| Settings \| Sync storage \|/);
    assert.match(text, /None\. Demo &lt;App&gt; does not collect any data\./);
    assert.match(text, /\(https:\/\/github\.com\/a\/demo\/issues\)/);
  });

  test('fieldsNeedingReview lists only marked fields', () => {
    assert.deepEqual(fieldsNeedingReview(legal), ['dataSent']);
  });

  test('terms name the license and link the privacy page', () => {
    const text = renderTerms(project, legal);
    assert.match(text, /MIT license/);
    assert.match(text, /\(\/demo\/privacy\/\)/);
  });
});
