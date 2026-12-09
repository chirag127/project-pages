import { aside, escapeMd, mdLink, mdTable } from '../build/markdown.ts';
import { isNeedsReview, type LegalData, type ProjectConfig, type Reviewable } from '../config/types.ts';

const REVIEW_BODY = 'This section has not been checked against the code yet. Do not rely on it until it is reviewed.';

/** Contact URL for a project: legal.contact or the repo's GitHub issues page. */
export function contactUrl(project: ProjectConfig): string {
  return project.legal?.contact ?? `${project.repoUrl.replace(/\/+$/, '')}/issues`;
}

function reviewNotice(): string {
  return aside('caution', 'Needs review', REVIEW_BODY);
}

function listSection<T>(
  value: Reviewable<T[]>,
  emptyText: string,
  headers: string[],
  row: (item: T) => string[],
): string {
  if (isNeedsReview(value)) return reviewNotice();
  if (value.length === 0) return emptyText;
  return mdTable(headers, value.map(row));
}

/** Fields of legal data that are still marked "needs review". */
export function fieldsNeedingReview(legal: LegalData): string[] {
  const fields = ['dataCollected', 'dataStored', 'dataSent', 'retention', 'permissions'] as const;
  return fields.filter(field => isNeedsReview(legal[field]));
}

function lastUpdatedLine(legal: LegalData): string {
  return `Last updated: ${escapeMd(legal.lastUpdated)}`;
}

/** Privacy policy body in Markdown. The page title comes from frontmatter. */
export function renderPrivacy(project: ProjectConfig, legal: LegalData): string {
  const name = escapeMd(project.name);
  const parts: string[] = [lastUpdatedLine(legal)];

  if (fieldsNeedingReview(legal).length > 0) {
    parts.push(
      aside(
        'caution',
        'Parts of this policy need review',
        'Some sections below are marked "Needs review". They have not been checked against the code yet.',
      ),
    );
  }

  parts.push(
    `This policy explains what data ${name} handles, where it goes and why. It is written from the project's source code and manifest.`,
    '## What data is collected',
    listSection(legal.dataCollected, `None. ${name} does not collect any data.`, ['Data', 'Why'], item => [
      item.data,
      item.purpose,
    ]),
    '## Where data is stored',
    listSection(legal.dataStored, `None. ${name} does not store any data.`, ['Data', 'Where'], item => [
      item.data,
      item.location,
    ]),
    '## What data is sent, and to whom',
    listSection(legal.dataSent, `None. ${name} does not send any data anywhere.`, ['Data', 'Sent to', 'Why'], item => [
      item.data,
      item.recipient,
      item.purpose,
    ]),
    '## How long data is kept',
    isNeedsReview(legal.retention) ? reviewNotice() : escapeMd(legal.retention),
    '## Permissions and why they are needed',
    listSection(
      legal.permissions,
      `None. ${name} asks for no special permissions.`,
      ['Permission', 'Why it is needed'],
      item => [item.name, item.reason],
    ),
  );

  if (legal.notes) {
    parts.push('## Notes', escapeMd(legal.notes));
  }

  parts.push(
    '## Changes to this policy',
    'When this policy changes, the date at the top changes too. The history of every change is in the source repository.',
    '## Contact',
    `Questions about privacy go to ${mdLink('the project issue tracker', contactUrl(project))}.`,
  );
  return `${parts.join('\n\n')}\n`;
}

/** Terms of use body in Markdown. */
export function renderTerms(project: ProjectConfig, legal: LegalData): string {
  const name = escapeMd(project.name);
  const license = escapeMd(project.license ?? 'MIT');
  const parts: string[] = [
    lastUpdatedLine(legal),
    '## Use of the software',
    `${name} is free and open source software under the ${license} license. You may use, copy, change and share it under that license. The full license text is in ${mdLink('the source repository', project.repoUrl)}.`,
    '## No warranty',
    `${name} is provided "as is", without warranty of any kind. The authors are not liable for any claim, damage or other liability that comes from using it.`,
    '## Privacy',
    `How ${name} handles data is described in ${mdLink('the privacy policy', `/${project.slug}/privacy/`)}.`,
  ];

  if (project.storeLinks && project.storeLinks.length > 0) {
    parts.push(
      '## Stores and other services',
      'When you get the software from a store, that store’s own terms also apply to the download.',
    );
  }

  parts.push(
    '## Changes to these terms',
    'When these terms change, the date at the top changes too. The history of every change is in the source repository.',
    '## Contact',
    `Questions about these terms go to ${mdLink('the project issue tracker', contactUrl(project))}.`,
  );
  return `${parts.join('\n\n')}\n`;
}
