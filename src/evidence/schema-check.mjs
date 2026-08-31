#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, parseArgs, readSource, runMain } from '../lib/cli.mjs';

function checkEntry(entry, index) {
  const findings = [];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) findings.push({ id: 'entry-not-object', index, state: 'observed', severity: 'medium' });
  else {
    if (!entry['@context']) findings.push({ id: 'missing-context', index, state: 'observed', severity: 'medium' });
    if (!entry['@type']) findings.push({ id: 'missing-type', index, state: 'observed', severity: 'medium' });
    if (entry.review?.reviewRating?.ratingValue && Number.isNaN(Number(entry.review.reviewRating.ratingValue))) findings.push({ id: 'non-numeric-rating', severity: 'medium', index, state: 'observed' });
    if (entry.author && typeof entry.author === 'object' && !entry.author.name && !entry.author.url && !entry.author['@id']) findings.push({ id: 'author-without-identity', severity: 'low', index, state: 'observed' });
  }
  return findings;
}

/**
 * Accepts a bare JSON-LD document or a full HTML page. When the input looks like
 * HTML, every `application/ld+json` block is extracted and checked independently, so
 * one malformed block does not hide the valid ones.
 * @param {string} text
 */
export function checkJsonLd(text) {
  const blocks = [...text.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/giu)]
    .map((match) => match[1].trim())
    .filter(Boolean);
  const looksLikeHtml = /<\s*(?:html|head|body|script|meta)\b/iu.test(text);

  if (looksLikeHtml) {
    if (!blocks.length) {
      return { input: 'html', blocks: 0, validJson: true, entries: 0, findings: [{ id: 'no-jsonld-found', state: 'observed', severity: 'info' }] };
    }
    const findings = [];
    let entries = 0;
    let allValid = true;
    blocks.forEach((raw, block) => {
      let parsed;
      try { parsed = JSON.parse(raw); }
      catch (error) {
        allValid = false;
        findings.push({ id: 'invalid-json', state: 'observed', severity: 'high', block, detail: error.message });
        return;
      }
      const list = Array.isArray(parsed) ? parsed : [parsed];
      entries += list.length;
      findings.push(...list.flatMap((entry, index) => checkEntry(entry, index).map((finding) => ({ ...finding, block }))));
    });
    return { input: 'html', blocks: blocks.length, validJson: allValid, entries, findings };
  }

  let parsed;
  try { parsed = JSON.parse(text); }
  catch (error) { return { input: 'jsonld', validJson: false, entries: 0, findings: [{ id: 'invalid-json', state: 'observed', severity: 'high', detail: error.message }] }; }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return { input: 'jsonld', validJson: true, entries: list.length, findings: list.flatMap(checkEntry) };
}

export async function main() {
  const { options } = parseArgs();
  const { text, source } = await readSource(options, { maxBytes: 2_000_000 });
  emitEvidence('schema-check', { ok: true, source, ...checkJsonLd(text) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'schema-check');
