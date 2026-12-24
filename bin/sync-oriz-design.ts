#!/usr/bin/env node
/** Copy an explicitly supplied, approved Oriz static build into the template. */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const approvedHash = 'a2852b868f79592853c4106347c98deaf9724ee7b57ba088ebfa6bfe53daef2b';
const [source, ...extra] = process.argv.slice(2);
if (!source || extra.length > 0) {
  throw new Error('Usage: node bin/sync-oriz-design.ts <approved-kit-dist/static.css>');
}
const asset = readFileSync(source);
const hash = createHash('sha256').update(asset).digest('hex');
if (hash !== approvedHash) {
  throw new Error(`Unapproved Oriz static asset: ${hash}. Review the new release before updating approvedHash.`);
}
const target = fileURLToPath(new URL('../app/public/assets/oriz-design.css', import.meta.url));
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, asset);
console.log(`Oriz static asset synchronized: ${hash} (${asset.byteLength} bytes)`);
