#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, objectsFromCsv, parseArgs, readExplicitFile, runMain } from '../lib/cli.mjs';

export function validateRedirectMap(text) {
  const rows = objectsFromCsv(text);
  const map = new Map();
  const findings = [];
  for (const [index, row] of rows.entries()) {
    const from = row.from || row.source || row.old_url || '';
    const to = row.to || row.target || row.new_url || '';
    const status = Number(row.expected_status || row.status || 0) || null;
    if (!from) findings.push({ id: 'missing-source', severity: 'high', row: index + 2, state: 'observed' });
    if (from && !/^(?:https?:\/\/|\/)/iu.test(from)) findings.push({ id: 'invalid-source-url', severity: 'high', row: index + 2, source: from, state: 'observed' });
    if (from && map.has(from)) findings.push({ id: 'duplicate-source', severity: 'high', row: index + 2, source: from, state: 'observed' });
    if (from) map.set(from, { to, status, row: index + 2 });
    if (to && from === to) findings.push({ id: 'self-redirect', severity: 'high', row: index + 2, source: from, state: 'observed' });
    if (to && !/^(?:https?:\/\/|\/)/iu.test(to)) findings.push({ id: 'invalid-target-url', severity: 'high', row: index + 2, target: to, state: 'observed' });
    if (to && (!status || status < 300 || status >= 400)) findings.push({ id: 'redirect-status-invalid', severity: 'high', row: index + 2, status, state: 'observed' });
    // A migration map states a permanent intent, so a temporary status keeps the old
    // URL alive in indexes. The tool cannot read intent, hence `inferred`.
    if (to && (status === 302 || status === 307)) findings.push({ id: 'temporary-redirect-in-migration-map', severity: 'medium', row: index + 2, status, source: from, state: 'inferred' });
    if (!to && (status === null || ![404, 410].includes(status))) findings.push({ id: 'missing-target-status', severity: 'medium', row: index + 2, status, state: 'observed' });
  }
  for (const [from, entry] of map) {
    const seen = new Set([from]);
    let cursor = entry.to;
    let hops = 0;
    let looped = false;
    while (cursor && map.has(cursor) && hops < rows.length + 1) {
      if (seen.has(cursor)) {
        findings.push({ id: 'redirect-loop', severity: 'critical', source: from, at: cursor, state: 'inferred' });
        looped = true;
        break;
      }
      seen.add(cursor); cursor = map.get(cursor).to; hops += 1;
    }
    // A chain that ends in a loop is already reported as a loop. Reporting both
    // doubles the count and buries the severity that matters.
    if (hops > 0 && !looped) findings.push({ id: 'redirect-chain', severity: 'medium', source: from, hops, terminal: cursor || null, state: 'measured' });
  }
  return { rows: rows.length, findings, valid: !findings.some((finding) => ['missing-source', 'invalid-source-url', 'duplicate-source', 'self-redirect', 'invalid-target-url', 'redirect-status-invalid', 'missing-target-status', 'redirect-loop', 'temporary-redirect-in-migration-map'].includes(finding.id)) };
}

export async function main() {
  const { options } = parseArgs();
  const file = String(options.file || '');
  if (!file) throw new Error('Provide --file mapping.csv');
  const input = await readExplicitFile(file);
  const result = validateRedirectMap(input.text);
  emitEvidence('redirect-map-validate', { ok: true, source: input.source, ...result });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'redirect-map-validate');
