#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, parseArgs, readExplicitFile, runMain } from '../lib/cli.mjs';
import { parseSitemap } from './sitemap.mjs';

export function diffSitemaps(beforeText, afterText) {
  const beforeParsed = parseSitemap(beforeText);
  const afterParsed = parseSitemap(afterText);
  const before = new Set(beforeParsed.urls);
  const after = new Set(afterParsed.urls);
  const added = [...after].filter((url) => !before.has(url)).sort();
  const removed = [...before].filter((url) => !after.has(url)).sort();
  const retained = [...after].filter((url) => before.has(url)).sort();

  // Structural defects in either input change how the diff should be read, so they
  // travel with it instead of being discarded.
  const findings = [
    ...(beforeParsed.findings ?? []).map((finding) => ({ ...finding, side: 'before' })),
    ...(afterParsed.findings ?? []).map((finding) => ({ ...finding, side: 'after' })),
    { id: 'sitemap-diff', state: 'measured', severity: 'info', added: added.length, removed: removed.length, retained: retained.length }
  ];
  if (removed.length) findings.push({ id: 'urls-removed', state: 'observed', severity: 'high', count: removed.length, urls: removed.slice(0, 50) });
  return { beforeKind: beforeParsed.kind, afterKind: afterParsed.kind, beforeCount: before.size, afterCount: after.size, added, removed, retained, findings };
}

export async function main() {
  const { options } = parseArgs();
  if (!options.before || !options.after) throw new Error('Provide --before and --after');
  const before = await readExplicitFile(String(options.before));
  const after = await readExplicitFile(String(options.after));
  emitEvidence('sitemap-diff', { ok: true, sources: [before.source, after.source], ...diffSitemaps(before.text, after.text) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'sitemap-diff');
