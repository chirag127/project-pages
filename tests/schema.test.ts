import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { SCHEMA_PATH } from '../src/config/load.ts';
import { PROJECT_TYPES } from '../src/config/types.ts';

const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));

describe('site.config.schema.json', () => {
  test('uses JSON Schema 2020-12', () => {
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  });

  test('lists the same project types as the TypeScript types', () => {
    assert.deepEqual(schema.$defs.project.properties.type.enum, [...PROJECT_TYPES]);
  });

  test('requires the core project fields', () => {
    assert.deepEqual(schema.$defs.project.required, ['slug', 'name', 'type', 'repoUrl', 'summary']);
  });

  test('requires every legal fact so none is skipped silently', () => {
    assert.deepEqual(schema.$defs.legal.required, [
      'lastUpdated',
      'dataCollected',
      'dataStored',
      'dataSent',
      'retention',
      'permissions',
    ]);
  });
});
