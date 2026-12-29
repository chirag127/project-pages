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

  test('requires only title and description at the site level', () => {
    assert.deepEqual(schema.$defs.site.required, ['title', 'description']);
  });

  test('validates the site base path pattern', () => {
    assert.equal(schema.$defs.site.properties.base.pattern, '^(/[A-Za-z0-9._~-]+)*/?$');
  });

  test('uses the httpsUrl pattern for site url and repoUrl', () => {
    assert.equal(schema.$defs.site.properties.url.$ref, '#/$defs/httpsUrl');
    assert.equal(schema.$defs.site.properties.repoUrl.$ref, '#/$defs/httpsUrl');
  });
});
