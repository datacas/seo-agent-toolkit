#!/usr/bin/env node
/**
 * Behavioural eval harness. Opt-in, non-blocking, provider-agnostic.
 *
 *   node evals/run.mjs                          validate cases only, contact nothing
 *   SEO_EVAL_PROVIDER=echo node evals/run.mjs   run behavioural cases
 *   node evals/run.mjs --suite routing          run one suite
 *   node evals/run.mjs --json                   machine-readable report
 *
 * A behavioural failure is information about quality, not a reason to block a
 * build. The harness exits 0 on behavioural failures and non-zero only when the
 * cases themselves are malformed or the provider is broken.
 */
import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
/** @param {string} name */
const flag = (name) => { const i = args.indexOf(`--${name}`); return i === -1 ? null : (args[i + 1] ?? true); };
const asJson = args.includes('--json');
const onlySuite = flag('suite');

const readJson = async (...parts) => JSON.parse(await readFile(join(root, ...parts), 'utf8'));
const manifest = await readJson('seo-agent-toolkit.json');
const routing = await readJson('evals', 'cases', 'routing.json');
const quality = await readJson('evals', 'cases', 'quality.json');

// ------------------------------------------------------- case validation (always)
/** @type {string[]} */
const structural = [];
const knownSkill = (name) => manifest.skills.includes(name);
const ids = new Set();

for (const [group, cases] of [['positive', routing.positive], ['negative', routing.negative], ['ambiguous', routing.ambiguous]]) {
  for (const item of cases) {
    if (!item.id) structural.push(`routing.${group}: a case has no id`);
    if (ids.has(item.id)) structural.push(`routing: duplicate case id ${item.id}`);
    ids.add(item.id);
    if (!item.request) structural.push(`routing.${item.id}: no request`);
    if (!item.rationale) structural.push(`routing.${item.id}: no rationale`);
    for (const name of [...(item.must_include ?? []), ...(item.must_not_include ?? []), ...(item.acceptable ?? []).flat()]) {
      if (!knownSkill(name)) structural.push(`routing.${item.id}: unknown skill ${name}`);
    }
  }
}
for (const item of quality.cases) {
  if (!knownSkill(item.skill)) structural.push(`quality.${item.id}: unknown skill ${item.skill}`);
  for (const pattern of [...(item.must_match ?? []), ...(item.must_not_match ?? [])]) {
    try { new RegExp(pattern, 'iu'); } catch { structural.push(`quality.${item.id}: invalid pattern ${pattern}`); }
  }
}
if (structural.length) {
  console.error(JSON.stringify({ ok: false, stage: 'cases', errors: structural }, null, 2));
  process.exit(1);
}

// -------------------------------------------------------------------- provider
const providerRef = process.env.SEO_EVAL_PROVIDER;
if (!providerRef) {
  const report = {
    ok: true, enabled: false, provider: null,
    cases: { positive: routing.positive.length, negative: routing.negative.length, ambiguous: routing.ambiguous.length, quality: quality.cases.length },
    note: 'Cases are valid. Set SEO_EVAL_PROVIDER to run behavioural evaluation.'
  };
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

/** Loading and validating the provider is part of the provider contract, so its
 * failures report the same way an execution failure does. */
const providerFailure = (message) => {
  console.error(JSON.stringify({ ok: false, stage: 'provider', provider: providerRef, error: message }, null, 2));
  process.exit(2);
};

const providerPath = isAbsolute(providerRef)
  ? providerRef
  : providerRef.includes('/') || providerRef.endsWith('.mjs')
    ? join(process.cwd(), providerRef)
    : join(root, 'evals', 'providers', `${providerRef}.mjs`);

let complete;
try {
  ({ default: complete } = await import(pathToFileURL(providerPath).href));
} catch (error) {
  providerFailure(`Cannot load provider from ${providerPath}: ${error instanceof Error ? error.message : String(error)}`);
}
if (typeof complete !== 'function') {
  providerFailure(`Provider at ${providerPath} must default-export a function`);
}

// ----------------------------------------------------------------- skill index
// The routing prompt gives the model exactly what a host gives it: names and
// descriptions. Nothing else, so the eval measures the descriptions themselves.
const index = [];
for (const name of manifest.skills) {
  const text = await readFile(join(root, 'skills', name, 'SKILL.md'), 'utf8');
  const description = (text.match(/^description:\s*(.+)$/mu)?.[1] ?? '').trim().replace(/^["']|["']$/gu, '');
  index.push(`- ${name}: ${description}`);
}
const routingSystem = [
  'You select which specialised skills, if any, apply to a user request.',
  'Available skills:', '', ...index, '',
  'Reply with a JSON array of the skill names that apply, most relevant first.',
  'Reply with [] when none of them applies. Output the array and nothing else.'
].join('\n');

/** @param {string} text @returns {string[]|null} */
const parseSelection = (text) => {
  const match = text.match(/\[[\s\S]*?\]/u);
  if (!match) return null;
  try { const value = JSON.parse(match[0]); return Array.isArray(value) ? value.map(String) : null; } catch { return null; }
};

/** @type {{ routing: any[], quality: any[] }} */
const results = { routing: [], quality: [] };
/** A provider failure is a harness failure, not a behavioural result. Report it as
 * such and stop, rather than scoring every case as a failure or leaking a stack. */
const run = async (system, prompt) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const answer = await complete({ system, prompt, signal: controller.signal });
    // The contract is `=> string`. Anything else is a broken provider, not a
    // behavioural result, so it fails the same way a load or execution error does.
    if (typeof answer !== 'string') {
      providerFailure(`Provider returned ${answer === null ? 'null' : typeof answer}; the contract requires a string`);
    }
    return answer;
  } catch (error) {
    providerFailure(error instanceof Error ? error.message : String(error));
  } finally { clearTimeout(timer); }
};

// ------------------------------------------------------------- routing suite
if (!onlySuite || onlySuite === 'routing') {
  for (const item of routing.positive) {
    const selected = parseSelection(await run(routingSystem, item.request)) ?? [];
    const missing = (item.must_include ?? []).filter((name) => !selected.includes(name));
    const forbidden = (item.must_not_include ?? []).filter((name) => selected.includes(name));
    results.routing.push({ id: item.id, group: 'positive', selected, missing, forbidden, pass: !missing.length && !forbidden.length });
  }
  for (const item of routing.negative) {
    const selected = parseSelection(await run(routingSystem, item.request)) ?? [];
    results.routing.push({ id: item.id, group: 'negative', selected, pass: selected.length === 0, note: item.rationale });
  }
  for (const item of routing.ambiguous) {
    const selected = parseSelection(await run(routingSystem, item.request)) ?? [];
    const matched = item.acceptable.some((option) => option.length === selected.length && option.every((name) => selected.includes(name)));
    results.routing.push({ id: item.id, group: 'ambiguous', selected, acceptable: matched, reported: true });
  }
}

// ------------------------------------------------------------- quality suite
if (!onlySuite || onlySuite === 'quality') {
  for (const item of quality.cases) {
    const skill = await readFile(join(root, 'skills', item.skill, 'SKILL.md'), 'utf8');
    const fixture = item.fixture ? await readFile(join(root, 'fixtures', item.fixture), 'utf8') : null;
    const prompt = [item.request, fixture ? `\n\n--- supplied material ---\n${fixture}` : ''].join('');
    const answer = await run(skill, prompt);
    const missed = (item.must_match ?? []).filter((pattern) => !new RegExp(pattern, 'iu').test(answer));
    const violated = (item.must_not_match ?? []).filter((pattern) => new RegExp(pattern, 'iu').test(answer));
    results.quality.push({ id: item.id, skill: item.skill, missed, violated, pass: !missed.length && !violated.length });
  }
}

// -------------------------------------------------------------------- report
const scored = [...results.routing.filter((r) => r.group !== 'ambiguous'), ...results.quality];
const passed = scored.filter((r) => r.pass).length;
const report = {
  ok: true, enabled: true, provider: providerRef,
  scored: scored.length, passed, failed: scored.length - passed,
  ambiguous: results.routing.filter((r) => r.group === 'ambiguous'),
  failures: scored.filter((r) => !r.pass),
  note: 'Behavioural results are quality information. They never block a build.'
};
if (asJson) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`provider: ${providerRef}`);
  console.log(`scored ${scored.length}  passed ${passed}  failed ${scored.length - passed}`);
  for (const failure of report.failures) console.log(`  FAIL ${failure.id} ${JSON.stringify({ missing: failure.missing, forbidden: failure.forbidden, selected: failure.selected, missed: failure.missed, violated: failure.violated })}`);
  for (const item of report.ambiguous) console.log(`  note ${item.id} selected ${JSON.stringify(item.selected)} acceptable=${item.acceptable}`);
}
