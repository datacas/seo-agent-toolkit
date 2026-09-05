#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { emitEvidence, parseArgs, readExplicitFile, required, runMain } from '../lib/cli.mjs';

const contextFields = ['query', 'platform', 'model', 'language', 'location', 'surface', 'trial'];
const stratumFields = ['platform', 'model', 'language', 'location', 'surface'];
const textValue = (value) => typeof value === 'string' && value.trim().length > 0;
const key = (row, fields = contextFields) => JSON.stringify(fields.map((field) => row[field]));

function hostname(raw) {
  const url = new URL(raw);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Citations must be HTTP(S) URLs without credentials');
  }
  return url.hostname.toLowerCase();
}

/** Validate annotations without inferring their truth or retrieving URLs. */
export function validateSnapshot(data) {
  if (!data || data.schemaVersion !== 1 || !textValue(data.brand) || !textValue(data.protocol)) {
    throw new Error('Expected schemaVersion 1, brand and protocol');
  }
  if (!Array.isArray(data.hosts) || !data.hosts.length || data.hosts.some((host) =>
    !textValue(host) || !/^[a-z0-9.-]+$/iu.test(host) || hostname(`https://${host}`) !== host.toLowerCase())) {
    throw new Error('hosts must contain exact hostnames, not URLs or paths');
  }
  if (!Array.isArray(data.observations)) throw new Error('observations must be an array');
  const seen = new Set();
  for (const [index, row] of data.observations.entries()) {
    if (!row || [...contextFields, 'observedAt', 'source'].some((field) => !textValue(row[field]))) {
      throw new Error(`Observation ${index}: missing context, timestamp or source`);
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(row.observedAt) ||
        !Number.isFinite(Date.parse(row.observedAt)) ||
        new Date(row.observedAt).toISOString() !== row.observedAt.replace(/(?<!\.\d{3})Z$/u, '.000Z')) {
      throw new Error(`Observation ${index}: observedAt must be a valid ISO UTC timestamp`);
    }
    if (!['answer', 'no_answer', 'unavailable'].includes(row.outcome)) throw new Error(`Observation ${index}: invalid outcome`);
    if (row.brandMentioned !== null && typeof row.brandMentioned !== 'boolean') {
      throw new Error(`Observation ${index}: brandMentioned must be boolean or null`);
    }
    if (row.citations !== null && !Array.isArray(row.citations)) throw new Error(`Observation ${index}: citations must be an array or null`);
    if (row.citations) for (const citation of row.citations) {
      if (!textValue(citation)) throw new Error(`Observation ${index}: invalid citation`);
      hostname(citation);
    }
    if (row.outcome !== 'answer' && (row.brandMentioned !== null || row.citations !== null)) {
      throw new Error(`Observation ${index}: non-answer metrics must be null`);
    }
    const identity = key(row);
    if (seen.has(identity)) throw new Error(`Observation ${index}: duplicate context/trial`);
    seen.add(identity);
  }
  return data;
}

function metric(row, name, hosts) {
  if (row.outcome !== 'answer') return null;
  if (name === 'mention') return row.brandMentioned;
  return row.citations === null ? null : row.citations.some((url) => hosts.has(hostname(url)));
}

function rate(values) {
  const known = values.filter((value) => value !== null);
  const positive = known.filter(Boolean).length;
  return { positive, denominator: known.length, rate: known.length ? positive / known.length : null,
    state: known.length ? 'measured' : 'not_measured' };
}

function summarizeRows(rows, hosts) {
  return {
    total: rows.length,
    answers: rows.filter((row) => row.outcome === 'answer').length,
    noAnswer: rows.filter((row) => row.outcome === 'no_answer').length,
    unavailable: rows.filter((row) => row.outcome === 'unavailable').length,
    mention: rate(rows.map((row) => metric(row, 'mention', hosts))),
    citation: rate(rows.map((row) => metric(row, 'citation', hosts)))
  };
}

export function summarizeSnapshot(input) {
  const data = validateSnapshot(input);
  const hosts = new Set(data.hosts.map((host) => host.toLowerCase()));
  const strata = new Map();
  for (const row of data.observations) {
    const id = key(row, stratumFields);
    if (!strata.has(id)) strata.set(id, []);
    strata.get(id).push(row);
  }
  return { ...summarizeRows(data.observations, hosts), strata: [...strata.values()].map((rows) => ({
    context: Object.fromEntries(stratumFields.map((field) => [field, rows[0][field]])),
    ...summarizeRows(rows, hosts)
  })) };
}

export function compareSnapshots(beforeInput, afterInput) {
  const before = validateSnapshot(beforeInput);
  const after = validateSnapshot(afterInput);
  const normalizedHosts = (data) => [...new Set(data.hosts.map((host) => host.toLowerCase()))].sort();
  if (before.brand !== after.brand || before.protocol !== after.protocol ||
      JSON.stringify(normalizedHosts(before)) !== JSON.stringify(normalizedHosts(after))) {
    return { comparable: false, reason: 'Brand, host set or collection protocol differs', paired: 0, metrics: null };
  }
  const prior = new Map(before.observations.map((row) => [key(row), row]));
  /** @type {any[][]} */
  const pairs = [];
  for (const row of after.observations) {
    const old = prior.get(key(row));
    if (old) {
      if (Date.parse(row.observedAt) <= Date.parse(old.observedAt)) throw new Error('Paired after timestamp must follow before');
      pairs.push([old, row]);
    }
  }
  const hosts = new Set(normalizedHosts(before));
  const metricsFor = (sample) => Object.fromEntries(['mention', 'citation'].map((name) => {
    const measured = sample.map(([old, row]) => [metric(old, name, hosts), metric(row, name, hosts)])
      .filter(([a, b]) => a !== null && b !== null);
    const a = rate(measured.map(([value]) => value));
    const b = rate(measured.map(([, value]) => value));
    return [name, { before: a, after: b, excludedPairs: sample.length - measured.length,
      deltaPercentagePoints: a.rate === null || b.rate === null ? null : (b.rate - a.rate) * 100 }];
  }));
  const strata = new Map();
  for (const pair of pairs) {
    const id = key(pair[0], stratumFields);
    if (!strata.has(id)) strata.set(id, []);
    strata.get(id).push(pair);
  }
  return { comparable: pairs.length > 0, paired: pairs.length,
    unmatchedBefore: before.observations.length - pairs.length,
    unmatchedAfter: after.observations.length - pairs.length,
    metrics: pairs.length ? metricsFor(pairs) : null,
    strata: [...strata.values()].map((sample) => ({
      context: Object.fromEntries(stratumFields.map((field) => [field, sample[0][0][field]])),
      paired: sample.length, metrics: metricsFor(sample)
    })) };
}

export async function main() {
  const { options } = parseArgs();
  if (options.url) throw new Error('Only explicit local snapshot files are supported');
  if (options.file && (options.before || options.after)) throw new Error('Use --file or --before/--after');
  if (options.file) {
    const input = await readExplicitFile(required(options, 'file'));
    const data = validateSnapshot(JSON.parse(input.text));
    emitEvidence('ai-observations', { source: input.source, scope: { brand: data.brand, hosts: data.hosts, protocol: data.protocol }, summary: summarizeSnapshot(data),
      observations: data.observations, findings: [{ id: 'annotation-provenance-unverified', state: 'not_measured',
        detail: 'Counts describe supplied annotations; capture contents were not verified by this tool.' }] });
    return;
  }
  const before = await readExplicitFile(required(options, 'before'));
  const after = await readExplicitFile(required(options, 'after'));
  const a = validateSnapshot(JSON.parse(before.text));
  const b = validateSnapshot(JSON.parse(after.text));
  const comparison = compareSnapshots(a, b);
  emitEvidence('ai-observations', { sources: [before.source, after.source],
    scope: { before: { brand: a.brand, hosts: a.hosts, protocol: a.protocol },
      after: { brand: b.brand, hosts: b.hosts, protocol: b.protocol } },
    before: summarizeSnapshot(a), after: summarizeSnapshot(b), comparison,
    observations: { before: a.observations, after: b.observations },
    findings: [{ id: 'annotation-provenance-unverified', state: 'not_measured',
      detail: 'Counts describe supplied annotations; capture contents were not verified by this tool.' },
    { id: comparison.comparable ? 'matched-sample-comparison' : 'samples-not-comparable',
      state: comparison.comparable ? 'measured' : 'not_measured',
      detail: 'Descriptive sample comparison only; no causal or population inference.' }] });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await runMain(main, 'ai-observations');
