#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, parseArgs, readExplicitFile, runMain } from '../lib/cli.mjs';

export function crossCheckHreflang(text) {
  const parsed = JSON.parse(text);
  const pages = Array.isArray(parsed) ? parsed : parsed.pages;
  if (!Array.isArray(pages)) throw new Error('Expected JSON array or { pages: [] }');
  const byUrl = new Map(pages.map((page) => [page.url, page]));
  const findings = [];
  for (const page of pages) {
    const annotations = page.hreflang ?? [];
    if (annotations.length && !annotations.some((entry) => entry.href === page.url)) {
      findings.push({ id: 'hreflang-self-reference-missing', severity: 'medium', source: page.url, state: 'observed' });
    }
    for (const link of annotations) {
      // x-default has its own presence, duplication and consistency checks below.
      // Running it through the reciprocity loop too reports one defect twice.
      if (String(link.lang ?? '').toLowerCase() === 'x-default') continue;
      const target = byUrl.get(link.href);
      if (!target) {
        findings.push({ id: 'hreflang-target-not-in-input', severity: 'medium', source: page.url, lang: link.lang, target: link.href, state: 'not_available' });
        continue;
      }
      // A return link must point back *for this page's own language*. Matching on href
      // alone lets an x-default entry satisfy a missing language pair, which is the
      // defect this check exists to catch.
      const selfLangs = (page.hreflang ?? [])
        .filter((entry) => entry.href === page.url && entry.lang && entry.lang !== 'x-default')
        .map((entry) => String(entry.lang).toLowerCase());
      const returned = (target.hreflang ?? []).some((candidate) =>
        candidate.href === page.url && candidate.lang && String(candidate.lang).toLowerCase() !== 'x-default' &&
        (!selfLangs.length || selfLangs.includes(String(candidate.lang).toLowerCase())));
      if (!returned) findings.push({ id: 'hreflang-return-link-missing', severity: 'high', source: page.url, target: link.href, lang: link.lang, state: 'observed' });
    }
  }
  // x-default is optional, so its absence is reported at info level. What *is* a
  // defect is a page declaring more than one, or the cluster disagreeing about which
  // URL is the default.
  const defaultsByPage = new Map();
  let pagesDeclaring = 0;
  for (const page of pages) {
    const defaults = (page.hreflang ?? []).filter((entry) => String(entry.lang ?? '').toLowerCase() === 'x-default');
    if (defaults.length) pagesDeclaring += 1;
    if (defaults.length > 1) {
      findings.push({ id: 'hreflang-multiple-x-default', severity: 'high', source: page.url, count: defaults.length, state: 'observed' });
    }
    // A page declaring more than one cannot be trusted to name the cluster default,
    // so it is excluded from the consistency check but still counted as declaring.
    if (defaults.length === 1) defaultsByPage.set(page.url, defaults[0].href);
  }

  const annotated = pages.filter((page) => (page.hreflang ?? []).length);
  // Absent and "present but invalid" are different states. Reporting a page that
  // declared two x-defaults as having none is misleading.
  if (annotated.length && pagesDeclaring === 0) {
    findings.push({ id: 'hreflang-x-default-absent', severity: 'info', state: 'observed', pages: annotated.length });
  }

  const declaredDefaults = [...new Set(defaultsByPage.values())];
  if (declaredDefaults.length > 1) {
    findings.push({ id: 'hreflang-x-default-inconsistent', severity: 'high', state: 'observed', targets: declaredDefaults });
  }
  for (const [source, href] of defaultsByPage) {
    if (!byUrl.has(href)) findings.push({ id: 'hreflang-x-default-target-not-in-input', severity: 'medium', source, target: href, state: 'not_available' });
  }

  const validityBreakingFindingIds = new Set(['hreflang-return-link-missing', 'hreflang-multiple-x-default', 'hreflang-x-default-inconsistent', 'hreflang-self-reference-missing']);
  return {
    pages: pages.length,
    // `pagesDeclaring` is what was observed; `usable` is what could be trusted.
    xDefault: { pagesDeclaring, usable: defaultsByPage.size, targets: declaredDefaults },
    findings,
    valid: !findings.some((finding) => validityBreakingFindingIds.has(finding.id))
  };
}

export async function main() {
  const { options } = parseArgs();
  if (!options.file) throw new Error('Provide --file with JSON pages and hreflang arrays');
  const input = await readExplicitFile(String(options.file));
  const result = crossCheckHreflang(input.text);
  emitEvidence('hreflang-check', { ok: true, source: input.source, ...result });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'hreflang-check');
