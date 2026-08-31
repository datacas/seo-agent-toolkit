#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, normalizeUrl, objectsFromCsv, parseArgs, readSource, runMain } from '../lib/cli.mjs';

const aliases = {
  url: ['url', 'address', 'page'], status: ['status', 'status_code', 'http_status'], title: ['title', 'page_title'], description: ['description', 'meta_description'], h1: ['h1', 'heading'], canonical: ['canonical', 'canonical_url'], robots: ['robots', 'robots_directive'], sitemap_url: ['sitemap_url', 'sitemap']
};

function pick(row, key) { return aliases[key].map((alias) => row[alias]).find((value) => value !== undefined) ?? ''; }

export function normalizeCrawl(text, baseUrl) {
  const input = objectsFromCsv(text);
  const rows = input.map((row, index) => {
    const rawUrl = pick(row, 'url');
    return { row: index + 2, url: normalizeUrl(rawUrl, baseUrl), status: Number(pick(row, 'status')) || null, title: pick(row, 'title'), description: pick(row, 'description'), h1: pick(row, 'h1'), canonical: normalizeUrl(pick(row, 'canonical'), baseUrl), robots: pick(row, 'robots'), sitemap_url: normalizeUrl(pick(row, 'sitemap_url'), baseUrl) };
  });
  const findings = [];
  rows.forEach((row) => {
    if (!/^https?:\/\//iu.test(row.url)) findings.push({ id: 'invalid-url', severity: 'medium', row: row.row, state: 'observed', value: row.url });
    if (!row.status) findings.push({ id: 'missing-status', severity: 'low', row: row.row, state: 'not_measured' });
  });
  return { rows, stats: { inputRows: input.length, normalizedRows: rows.length, non2xx: rows.filter((row) => row.status && (row.status < 200 || row.status >= 300)).length }, findings };
}

export async function main() {
  const { options } = parseArgs();
  const { text, source } = await readSource(options, { maxBytes: 20_000_000 });
  emitEvidence('crawl-normalize', { ok: true, source, ...normalizeCrawl(text, options.base_url ? String(options.base_url) : undefined) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'crawl-normalize');
