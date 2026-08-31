#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, normalizeUrl, parseArgs, readSource, runMain } from '../lib/cli.mjs';

function decode(value) {
  return value.replaceAll(/&amp;/giu, '&').replaceAll(/&quot;/giu, '"').replaceAll(/&#39;/giu, "'").replaceAll(/&lt;/giu, '<').replaceAll(/&gt;/giu, '>').trim();
}

function attrs(tag) {
  const output = {};
  for (const match of tag.matchAll(/([a-z_:][-a-z0-9_:]*)\s*=\s*(["'])([\s\S]*?)\2/giu)) output[match[1].toLowerCase()] = decode(match[3]);
  return output;
}

function matches(html, expression) { return [...html.matchAll(expression)]; }

export function extractPageSignals(html, source = {}) {
  const titleValues = matches(html, /<title\b[^>]*>([\s\S]*?)<\/title>/giu).map((match) => decode(match[1].replaceAll(/<[^>]+>/gu, '')));
  const meta = matches(html, /<meta\b[^>]*>/giu).map((match) => attrs(match[0]));
  const descriptions = meta.filter((item) => item.name?.toLowerCase() === 'description').map((item) => item.content ?? '').filter(Boolean);
  const robots = meta.filter((item) => item.name?.toLowerCase() === 'robots').map((item) => item.content ?? '').filter(Boolean);
  const links = matches(html, /<link\b[^>]*>/giu).map((match) => attrs(match[0]));
  const canonicals = links.filter((item) => item.rel?.toLowerCase().split(/\s+/u).includes('canonical')).map((item) => item.href).filter(Boolean);
  const hreflang = links.filter((item) => item.rel?.toLowerCase().split(/\s+/u).includes('alternate') && item.hreflang && item.href).map((item) => ({ lang: item.hreflang, href: item.href }));
  const h1 = matches(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/giu).map((match) => decode(match[1].replaceAll(/<[^>]+>/gu, '')));
  const rawLinks = matches(html, /<a\b[^>]*>/giu).map((match) => attrs(match[0]).href).filter(Boolean);
  const base = source.url ?? undefined;
  const linksNormalized = rawLinks.map((href) => normalizeUrl(href, base));
  const internalLinks = base ? linksNormalized.filter((href) => { try { return new URL(href).origin === new URL(base).origin; } catch { return false; } }) : linksNormalized;
  const jsonLd = [];
  const jsonLdWarnings = [];
  for (const match of matches(html, /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/giu)) {
    const raw = match[1].trim();
    try {
      const value = JSON.parse(raw);
      const entries = Array.isArray(value) ? value : [value];
      for (const entry of entries) {
        jsonLd.push(entry);
        if (!entry || typeof entry !== 'object' || !entry['@context'] || !entry['@type']) jsonLdWarnings.push('JSON-LD entry lacks @context or @type');
      }
    } catch (error) {
      jsonLdWarnings.push(`Invalid JSON-LD: ${error.message}`);
    }
  }
  const images = matches(html, /<img\b[^>]*>/giu).map((match) => attrs(match[0])).map((image) => ({
    src: image.src ? normalizeUrl(image.src, base) : '',
    alt: image.alt ?? null,
    hasAlt: 'alt' in image,
    loading: image.loading ?? null,
    width: image.width ?? null,
    height: image.height ?? null,
    srcset: Boolean(image.srcset)
  }));
  const missingAlt = images.filter((image) => !image.hasAlt);
  const emptyAlt = images.filter((image) => image.hasAlt && image.alt === '');

  const distinctCanonicals = [...new Set(canonicals)];
  const findings = [];
  if (!titleValues.length) findings.push({ id: 'missing-title', state: 'observed', severity: 'medium', present: false });
  if (titleValues.length > 1 || new Set(titleValues).size > 1) findings.push({ id: 'multiple-title', state: 'observed', severity: 'low', count: titleValues.length });
  if (!descriptions.length) findings.push({ id: 'missing-description', state: 'observed', severity: 'low', present: false });
  if (h1.length > 1) findings.push({ id: 'multiple-h1', state: 'observed', severity: 'low', count: h1.length });
  if (distinctCanonicals.length > 1) findings.push({ id: 'canonical-conflict', state: 'observed', severity: 'high', values: distinctCanonicals });
  if (robots.some((value) => /\bnoindex\b/iu.test(value)) && canonicals.length && !robots.some((value) => /\bnone\b/iu.test(value))) findings.push({ id: 'conflicting-robots-canonical', state: 'inferred', severity: 'high' });
  for (const warning of jsonLdWarnings) findings.push({ id: 'jsonld-parse-warning', state: 'observed', severity: 'medium', detail: warning });
  // A missing alt attribute is an accessibility and image-search gap. An empty alt is
  // a deliberate "decorative" signal, so it is reported separately and far lower.
  if (missingAlt.length) findings.push({ id: 'image-missing-alt', state: 'observed', severity: 'medium', count: missingAlt.length, srcs: missingAlt.map((image) => image.src).filter(Boolean).slice(0, 20) });
  if (emptyAlt.length) findings.push({ id: 'image-empty-alt', state: 'observed', severity: 'info', count: emptyAlt.length });
  const duplicateTargets = [...new Set(linksNormalized.filter((href, index) => linksNormalized.indexOf(href) !== index))];
  if (duplicateTargets.length) findings.push({ id: 'duplicate-internal-target', state: 'observed', severity: 'low', targets: duplicateTargets });
  const jsonLdUrls = jsonLd.flatMap((entry) => entry && typeof entry === 'object' && typeof entry.url === 'string' ? [entry.url] : []);
  if (canonicals[0] && jsonLdUrls.length && !jsonLdUrls.includes(canonicals[0])) findings.push({ id: 'jsonld-canonical-mismatch', state: 'inferred', severity: 'medium', canonical: canonicals[0], jsonLdUrls });
  return {
    source,
    signals: {
      title: { values: titleValues, count: titleValues.length },
      description: { values: descriptions, count: descriptions.length },
      robots,
      canonical: { values: distinctCanonicals, count: canonicals.length },
      h1: { values: h1, count: h1.length },
      hreflang,
      links: { all: linksNormalized, internal: internalLinks, count: linksNormalized.length },
      images: { count: images.length, missingAlt: missingAlt.length, emptyAlt: emptyAlt.length, items: images.slice(0, 100) },
      jsonLd: { entries: jsonLd, warnings: jsonLdWarnings, count: jsonLd.length }
    },
    findings
  };
}

export async function main() {
  const { text, source } = await readSource(parseArgs().options, { timeoutMs: 10000, maxBytes: 4_000_000 });
  const pageSource = source.kind === 'url' ? { ...source, url: source.url } : source;
  emitEvidence('page-signals', { ok: true, ...extractPageSignals(text, pageSource) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'page-signals');
