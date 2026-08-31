#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, objectsFromCsv, parseArgs, readExplicitFile, runMain } from '../lib/cli.mjs';
import { validateRedirectMap } from './redirect-map-validate.mjs';

const comparableFields = ['status', 'title', 'canonical', 'robots'];
function indexRows(text) { return new Map(objectsFromCsv(text).filter((row) => row.url).map((row) => [row.url, row])); }

/**
 * @param {string} beforeText
 * @param {string} afterText
 * @param {string|null} [mappingText]
 */
export function compareMigration(beforeText, afterText, mappingText = null) {
  const before = indexRows(beforeText); const after = indexRows(afterText); const changes = [];
  for (const [url, oldRow] of before) {
    const current = after.get(url);
    if (!current) changes.push({ url, id: 'url-disappeared', state: 'observed' });
    else for (const field of comparableFields) if ((oldRow[field] ?? '') !== (current[field] ?? '')) changes.push({ url, field, before: oldRow[field] ?? '', after: current[field] ?? '', id: `changed-${field}`, state: 'measured' });
  }
  for (const url of after.keys()) if (!before.has(url)) changes.push({ url, id: 'url-added', state: 'observed' });
  const result = { beforeCount: before.size, afterCount: after.size, changes, findings: [{ id: 'before-after-url-status-difference', state: 'measured', changes: changes.length }] };
  if (mappingText !== null) {
    result.redirectMap = validateRedirectMap(mappingText);
    const mappingRows = objectsFromCsv(mappingText);
    for (const [index, row] of mappingRows.entries()) {
      const from = row.from || row.source || row.old_url || '';
      const to = row.to || row.target || row.new_url || '';
      const expected = Number(row.expected_status || row.status || 0) || null;
      const observed = after.get(from);
      if (observed && expected && Number(observed.status) !== expected) changes.push({ id: 'migration-mapping-status-mismatch', url: from, expected, observed: Number(observed.status) || null, row: index + 2, state: 'measured' });
      if (to && !after.has(to)) changes.push({ id: 'migration-target-not-in-after', source: from, target: to, row: index + 2, state: 'observed' });
    }
    result.findings = [{ id: 'before-after-url-status-difference', state: 'measured', changes: changes.length }];
  }
  return result;
}

export async function main() {
  const { options } = parseArgs();
  if (!options.before || !options.after) throw new Error('Provide --before and --after');
  const before = await readExplicitFile(String(options.before)); const after = await readExplicitFile(String(options.after));
  const mapping = options.mapping ? await readExplicitFile(String(options.mapping)) : null;
  emitEvidence('migration-compare', { ok: true, sources: [before.source, after.source, ...(mapping ? [mapping.source] : [])], ...compareMigration(before.text, after.text, mapping?.text ?? null) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'migration-compare');
