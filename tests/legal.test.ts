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

/** Legal data with every fact filled and nothing collected, stored or sent. */
const nothing: LegalData = {
  lastUpdated: '2026-01-31',
  dataCollected: [],
  dataStored: [],
  dataSent: [],
  retention: 'No data is kept.',
  permissions: [],
};

/** Legal data where the project sends data to a named service. */
const sending: LegalData = {
  lastUpdated: '2026-12-09',
  dataCollected: [{ data: 'Page text you select', purpose: 'Translate it.' }],
  dataStored: [{ data: 'Recent translations', location: 'Local storage' }],
  dataSent: [{ data: 'Page text you select', recipient: 'Example Translate API', purpose: 'Translate it.' }],
  retention: 'Recent translations stay until you clear them.',
  permissions: [{ name: 'activeTab', reason: 'Reads the selected text.' }],
};

/** Second-level headings of a page body, in order. */
function headings(text: string): string[] {
  return [...text.matchAll(/^## (.+)$/gm)].map(match => match[1] ?? '');
}

function section(text: string, heading: string): string {
  const start = text.indexOf(`## ${heading}\n`);
  assert.notEqual(start, -1, `missing section: ${heading}`);
  const rest = text.slice(start + heading.length + 4);
  const end = rest.search(/^## /m);
  return end === -1 ? rest : rest.slice(0, end);
}

describe('contactUrl', () => {
  test('defaults to the GitHub issues URL', () => {
    assert.equal(contactUrl(project), 'https://github.com/a/demo/issues');
  });

  test('uses legal.contact when set', () => {
    const withContact = { ...project, legal: { ...nothing, contact: 'https://example.org/help' } };
    assert.equal(contactUrl(withContact), 'https://example.org/help');
    assert.match(
      renderPrivacy(withContact, withContact.legal),
      /\[the project contact page\]\(https:\/\/example\.org\/help\)/,
    );
  });
});

describe('fieldsNeedingReview', () => {
  test('lists only marked fields', () => {
    assert.deepEqual(fieldsNeedingReview(legal), ['dataSent']);
  });

  test('lists nothing when every fact is filled', () => {
    assert.deepEqual(fieldsNeedingReview(nothing), []);
    assert.deepEqual(fieldsNeedingReview(sending), []);
  });

  test('keeps the field order and finds marked cells and notes', () => {
    const data = {
      ...nothing,
      dataCollected: 'needs review',
      dataStored: [{ data: 'Settings', location: 'Needs Review' }],
      retention: 'needs review',
      permissions: 'needs review',
      notes: 'needs review',
    } satisfies LegalData;
    assert.deepEqual(fieldsNeedingReview(data), [
      'dataCollected',
      'dataStored[0].location',
      'retention',
      'permissions',
      'notes',
    ]);
  });
});

describe('renderPrivacy', () => {
  test('shows the given date first, never a computed one', () => {
    assert.match(renderPrivacy(project, legal), /^Last updated: 2026-12-09\n/);
    assert.match(renderPrivacy(project, nothing), /^Last updated: 2026-01-31\n/);
  });

  test('has no H1, because Starlight renders the title', () => {
    assert.doesNotMatch(renderPrivacy(project, sending), /^# /m);
  });

  test('covers every section the stores ask for, in order', () => {
    assert.deepEqual(headings(renderPrivacy(project, sending)), [
      'About this policy',
      'What data is collected',
      'How data is used',
      'Where data is stored',
      'What data is shared, and with whom',
      'How long data is kept',
      'Your choices and deleting data',
      'Security',
      'Permissions and why they are needed',
      "Children's privacy",
      'Changes to this policy',
      'Contact',
    ]);
  });

  test('marks review fields and lists real data', () => {
    const text = renderPrivacy(project, legal);
    assert.match(text, /:::caution\[Needs review\]/);
    assert.match(text, /:::caution\[Parts of this policy need review\]/);
    assert.match(text, /\| Settings \| Sync storage \|/);
    assert.match(text, /None\. Demo &lt;App&gt; does not collect any data\./);
    assert.match(text, /\(https:\/\/github\.com\/a\/demo\/issues\)/);
  });

  test('the summary notice names each section that needs review', () => {
    const text = renderPrivacy(project, legal);
    const summary = /:::caution\[Parts of this policy need review\]\n(.+)\n:::/.exec(text)?.[1] ?? '';
    assert.match(summary, /What data is shared, and with whom/);
    assert.match(summary, /How data is used/);
    assert.doesNotMatch(summary, /Where data is stored/);
  });

  test('a review field shows a notice, not a guess', () => {
    const text = renderPrivacy(project, legal);
    const shared = section(text, 'What data is shared, and with whom');
    assert.match(shared, /:::caution\[Needs review\]/);
    assert.doesNotMatch(shared, /\| Data \|/);
    assert.doesNotMatch(shared, /None\./);
  });

  test('a marked retention field shows a notice', () => {
    const text = renderPrivacy(project, { ...nothing, retention: 'needs review' });
    assert.match(section(text, 'How long data is kept'), /:::caution\[Needs review\]/);
  });

  test('a marked table cell renders a visible label and a notice', () => {
    const data = { ...nothing, permissions: [{ name: 'storage', reason: 'needs review' }] } satisfies LegalData;
    const permissions = section(renderPrivacy(project, data), 'Permissions and why they are needed');
    assert.match(permissions, /\| storage \| Needs review \(not checked yet\) \|/);
    assert.match(permissions, /:::caution\[Needs review\]/);
  });

  test('a project that handles no data says so plainly', () => {
    const text = renderPrivacy(project, nothing);
    assert.doesNotMatch(text, /:::caution/);
    assert.match(text, /does not collect or send data, so no data is sold or shared/);
    assert.match(text, /There is nothing to delete/);
    assert.match(text, /collects no data from anyone, including children/);
    assert.match(text, /asks for no special permissions/);
  });

  test('a project that sends data lists the recipient and how to delete', () => {
    const text = renderPrivacy(project, sending);
    assert.doesNotMatch(text, /:::caution/);
    assert.match(text, /\| Page text you select \| Example Translate API \| Translate it\. \|/);
    assert.match(section(text, 'Your choices and deleting data'), /remove the extension from your browser/);
    assert.match(section(text, 'Security'), /sends data only to the services listed above/);
    assert.match(section(text, "Children's privacy"), /not directed at children under 13/);
  });

  test('the delete advice matches the project type', () => {
    const app = { ...project, type: 'android' } satisfies ProjectConfig;
    assert.match(renderPrivacy(app, sending), /clear the app's storage in Android settings/);
    const site = { ...project, type: 'webapp' } satisfies ProjectConfig;
    assert.match(renderPrivacy(site, sending), /clear the site data for this site/);
  });

  test('notes render escaped, and marked notes show a notice', () => {
    const withNotes = renderPrivacy(project, { ...nothing, notes: 'Uses <b>no</b> cookies.' });
    assert.match(section(withNotes, 'Notes'), /Uses &lt;b&gt;no&lt;\/b&gt; cookies\./);
    const marked = renderPrivacy(project, { ...nothing, notes: 'needs review' });
    assert.match(section(marked, 'Notes'), /:::caution\[Needs review\]/);
    assert.doesNotMatch(renderPrivacy(project, nothing), /## Notes/);
  });

  test('escapes Markdown in config text', () => {
    const data = { ...nothing, dataStored: [{ data: 'A | B', location: '*disk*' }] } satisfies LegalData;
    assert.match(renderPrivacy(project, data), /\| A \\\| B \| \\\*disk\\\* \|/);
  });
});

describe('renderTerms', () => {
  test('names the license and links the privacy page', () => {
    const text = renderTerms(project, legal);
    assert.match(text, /MIT license/);
    assert.match(text, /\(\/demo\/privacy\/\)/);
  });

  test('shows the given date first', () => {
    assert.match(renderTerms(project, nothing), /^Last updated: 2026-01-31\n/);
  });

  test('covers license, acceptable use, warranty and liability', () => {
    assert.deepEqual(headings(renderTerms(project, nothing)), [
      'Agreement',
      'License',
      'Acceptable use',
      'No warranty',
      'Limit of liability',
      'Privacy',
      'Changes to these terms',
      'Contact',
    ]);
    const text = renderTerms(project, nothing);
    assert.match(text, /"as is"/);
    assert.match(text, /merchantability, fitness for a particular purpose and non-infringement/);
    assert.match(text, /not liable for any claim, damages or other liability/);
  });

  test('uses the configured license', () => {
    assert.match(renderTerms({ ...project, license: 'Apache-2.0' }, nothing), /under the Apache-2\.0 license/);
  });

  test('a license marked "needs review" shows a notice', () => {
    const text = renderTerms({ ...project, license: 'needs review' }, nothing);
    assert.match(text, /:::caution\[Parts of these terms need review\]/);
    assert.match(section(text, 'License'), /:::caution\[Needs review\]/);
    assert.doesNotMatch(text, /needs review license/);
  });

  test('lists store links and data recipients as other services', () => {
    const withStore = {
      ...project,
      storeLinks: [{ store: 'chrome', label: 'Chrome Web Store', url: 'https://chromewebstore.google.com/detail/x' }],
    } satisfies ProjectConfig;
    const other = section(renderTerms(withStore, sending), 'Stores and other services');
    assert.match(other, /\[Chrome Web Store\]\(https:\/\/chromewebstore\.google\.com\/detail\/x\)/);
    assert.match(other, /- Example Translate API/);
    assert.doesNotMatch(renderTerms(project, nothing), /## Stores and other services/);
  });

  test('contact goes to the issue tracker', () => {
    assert.match(
      section(renderTerms(project, nothing), 'Contact'),
      /\[the project issue tracker\]\(https:\/\/github\.com\/a\/demo\/issues\)/,
    );
  });
});
