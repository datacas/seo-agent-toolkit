#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, objectsFromCsv, parseArgs, readSource, runMain } from '../lib/cli.mjs';

const fields = ['title', 'description', 'h1'];
export function duplicateMetadata(text) {
  const rows = objectsFromCsv(text);
  const groups = {};
  for (const field of fields) {
    const byValue = new Map();
    for (const row of rows) {
      const value = (row[field] ?? '').trim();
      if (!value) continue;
      if (!byValue.has(value)) byValue.set(value, []);
      byValue.get(value).push(row.url ?? '');
    }
    groups[field] = [...byValue.entries()].filter(([, urls]) => urls.length > 1).map(([value, urls]) => ({ value, urls, count: urls.length, state: 'observed' }));
  }
  return { inputRows: rows.length, duplicates: groups, findings: Object.entries(groups).flatMap(([field, values]) => values.map((value) => ({ id: `duplicate-${field}`, ...value }))) };
}

export async function main() {
  const { options } = parseArgs();
  const { text, source } = await readSource(options, { maxBytes: 20_000_000 });
  emitEvidence('duplicate-metadata', { ok: true, source, ...duplicateMetadata(text) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'duplicate-metadata');
