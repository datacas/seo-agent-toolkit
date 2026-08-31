#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, objectsFromCsv, parseArgs, readExplicitFile, runMain } from '../lib/cli.mjs';

export function buildLinkGraph(text) {
  let edges = [];
  try {
    const parsed = JSON.parse(text);
    const pages = Array.isArray(parsed) ? parsed : parsed.pages;
    if (Array.isArray(pages)) for (const page of pages) for (const target of page.targets ?? page.links ?? page.internalLinks ?? []) edges.push({ source: page.url ?? page.source ?? '', target: typeof target === 'string' ? target : target.href });
  } catch {
    edges = objectsFromCsv(text).map((row) => ({ source: row.source || row.from || '', target: row.target || row.to || '' }));
  }
  edges = edges.filter((edge) => edge.source && edge.target);
  const nodes = new Map();
  for (const edge of edges) {
    if (!nodes.has(edge.source)) nodes.set(edge.source, { url: edge.source, inDegree: 0, outDegree: 0 });
    if (!nodes.has(edge.target)) nodes.set(edge.target, { url: edge.target, inDegree: 0, outDegree: 0 });
    nodes.get(edge.source).outDegree += 1; nodes.get(edge.target).inDegree += 1;
  }
  const list = [...nodes.values()].sort((a, b) => a.url.localeCompare(b.url));
  const orphanCandidates = list.filter((node) => node.inDegree === 0).map((node) => node.url);
  const deadEnds = list.filter((node) => node.outDegree === 0).map((node) => node.url);

  // Graph properties are only meaningful for the supplied edge set. A page with no
  // inbound edge here may still be linked from a page that was not supplied, so the
  // state is `inferred`, never `observed`.
  const findings = [];
  if (orphanCandidates.length) {
    findings.push({ id: 'orphan-candidate', severity: 'high', state: 'inferred', count: orphanCandidates.length, urls: orphanCandidates.slice(0, 50) });
  }
  if (deadEnds.length) {
    findings.push({ id: 'dead-end-page', severity: 'low', state: 'observed', count: deadEnds.length, urls: deadEnds.slice(0, 50) });
  }
  if (!edges.length) {
    findings.push({ id: 'no-edges-supplied', severity: 'info', state: 'not_available' });
  }
  return { edges, nodes: list, orphanCandidates, deadEnds, findings };
}

export async function main() {
  const { options } = parseArgs();
  if (!options.file) throw new Error('Provide --file with JSON or CSV edges');
  const input = await readExplicitFile(String(options.file));
  emitEvidence('link-graph', { ok: true, source: input.source, ...buildLinkGraph(input.text) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'link-graph');
