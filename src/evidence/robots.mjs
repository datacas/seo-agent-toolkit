#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, parseArgs, readSource, runMain } from '../lib/cli.mjs';

export function parseRobots(text, requestedAgent = '*') {
  /** @type {any[]} */
  const groups = [];
  const globalSitemaps = [];
  let current = null;
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.replace(/#.*/u, '').trim();
    if (!line) { current = null; continue; }
    if (!line.includes(':')) continue;
    const [keyRaw, ...rest] = line.split(':');
    const key = keyRaw.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (key === 'user-agent') {
      if (!current || current.hasDirectives) {
        current = /** @type {{agents: string[], allow: string[], disallow: string[], sitemap: string[], hasDirectives: boolean}} */ ({ agents: [], allow: [], disallow: [], sitemap: [], hasDirectives: false });
        groups.push(current);
      }
      current.agents.push(value);
    } else if (current && key === 'allow') current.allow.push(value);
    else if (current && key === 'disallow') current.disallow.push(value);
    else if (key === 'sitemap') { globalSitemaps.push(value); if (current) current.sitemap.push(value); }
    if (current && key !== 'user-agent') current.hasDirectives = true;
  }
  const selected = groups.filter((group) => group.agents.some((agent) => agent === '*' || agent.toLowerCase() === requestedAgent.toLowerCase()));
  return { requestedAgent, groups, selected, sitemaps: [...new Set(globalSitemaps)] };
}

export async function main() {
  const { options } = parseArgs();
  const { text, source } = await readSource(options, { defaultUrlPath: '/robots.txt', maxBytes: 1_000_000 });
  emitEvidence('robots', { ok: true, source, ...parseRobots(text, options.user_agent ? String(options.user_agent) : '*') });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'robots');
