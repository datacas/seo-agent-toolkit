#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { csvRows, emitEvidence, normalizeUrl, parseArgs, readSource, runMain } from '../lib/cli.mjs';

export function parseSitemap(text, base) {
  const locs = [...text.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc>/giu)].map((match) => normalizeUrl(match[1].replaceAll(/<!\[CDATA\[|\]\]>/gu, '').trim(), base));
  const lastmods = [...text.matchAll(/<lastmod\b[^>]*>([\s\S]*?)<\/lastmod>/giu)].map((match) => match[1].trim());
  if (!locs.length && !/<(?:urlset|sitemapindex)\b/iu.test(text)) {
    // Plain text or CSV. A CSV row is not a URL: take the first field that is one,
    // preferring a header named url/loc/address when the file has a header row.
    const rows = text.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
    const isUrl = (value) => /^https?:\/\//iu.test(value);
    const split = (line) => (line.includes(',') ? csvRows(line)[0] ?? [line] : [line]);

    let column = -1;
    const header = rows[0] ? split(rows[0]) : [];
    if (header.length && !header.some(isUrl)) {
      column = header.findIndex((name) => ['url', 'loc', 'address', 'source', 'page'].includes(name.trim().toLowerCase()));
    }
    const body = column === -1 && header.some(isUrl) ? rows : rows.slice(1);
    const urls = body.flatMap((line) => {
      const fields = split(line).map((field) => field.trim());
      const candidate = column >= 0 ? fields[column] : fields.find(isUrl);
      return candidate && isUrl(candidate) ? [candidate] : [];
    });
    const skipped = body.length - urls.length;
    const findings = skipped > 0 ? [{ id: 'unparsed-row', state: 'observed', severity: 'low', count: skipped }] : [];
    return { kind: column >= 0 || rows.some((line) => line.includes(',')) ? 'csv' : 'text', urls: [...new Set(urls)], lastmods: [], findings };
  }
  const kind = /<sitemapindex\b/iu.test(text) ? 'index' : 'urlset';
  const urls = [...new Set(locs)];
  const findings = [];
  if (locs.length !== urls.length) {
    findings.push({ id: 'duplicate-loc', severity: 'medium', state: 'observed', duplicates: locs.length - urls.length });
  }
  const invalid = urls.filter((url) => !/^https?:\/\//iu.test(url));
  if (invalid.length) findings.push({ id: 'invalid-loc', severity: 'high', state: 'observed', count: invalid.length, urls: invalid.slice(0, 50) });
  if (lastmods.length && lastmods.length < urls.length) {
    findings.push({ id: 'partial-lastmod', severity: 'low', state: 'observed', withLastmod: lastmods.length, urls: urls.length });
  }
  return { kind, urls, lastmods, findings };
}

export async function main() {
  const { options } = parseArgs();
  const { text, source } = await readSource(options, { maxBytes: 8_000_000 });
  emitEvidence('sitemap', { ok: true, source, ...parseSitemap(text, source.url) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'sitemap');
