#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, fetchText, parseArgs, runMain, validateTargetUrl } from '../lib/cli.mjs';

export async function traceHttp(rawUrl, { maxRedirects = 10, timeoutMs = 10000 } = {}) {
  let current = validateTargetUrl(rawUrl).href;
  const visited = new Set();
  const hops = [];
  for (let hop = 0; hop <= Number(maxRedirects); hop += 1) {
    if (visited.has(current)) return { start: rawUrl, hops, outcome: 'loop', finalUrl: current };
    visited.add(current);
    const result = await fetchText(current, { timeoutMs, redirect: 'manual', readBody: false });
    const location = result.response.headers.get('location');
    hops.push({ hop, url: current, status: result.response.status, statusText: result.response.statusText, location });
    if (!location || result.response.status < 300 || result.response.status >= 400) return { start: rawUrl, hops, outcome: 'complete', finalUrl: current, finalStatus: result.response.status };
    current = validateTargetUrl(new URL(location, current).href).href;
  }
  return { start: rawUrl, hops, outcome: 'too_many_redirects', finalUrl: current };
}

export async function main() {
  const { options } = parseArgs();
  if (!options.url) throw new Error('Provide an explicit --url');
  const trace = await traceHttp(String(options.url), options);
  emitEvidence('http-trace', { ok: true, sources: [{ kind: 'url', url: String(options.url), status: trace.finalStatus ?? trace.status ?? null }], ...trace });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'http-trace');
