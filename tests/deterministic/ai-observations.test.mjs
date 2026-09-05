import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { compareSnapshots, summarizeSnapshot, validateSnapshot } from '../../src/evidence/ai-observations.mjs';

const before = JSON.parse(await readFile(new URL('../../fixtures/ai-visibility/before.json', import.meta.url), 'utf8'));
const after = JSON.parse(await readFile(new URL('../../fixtures/ai-visibility/after.json', import.meta.url), 'utf8'));
const copy = (data) => structuredClone(data);

test('unknown citations stay outside the denominator; mentions are independent', () => {
  const summary = summarizeSnapshot(before);
  assert.equal(summary.mention.denominator, 2);
  assert.equal(summary.mention.rate, 0.5);
  assert.equal(summary.citation.denominator, 1);
  assert.equal(summary.citation.rate, 0);
  const unknown = copy(before);
  unknown.observations.forEach((row) => { row.citations = null; });
  assert.equal(summarizeSnapshot(unknown).citation.rate, null);
  assert.equal(summarizeSnapshot(unknown).citation.state, 'not_measured');
});

test('delta uses only jointly measured pairs and preserves excluded counts', () => {
  const result = compareSnapshots(before, after);
  assert.equal(result.paired, 2);
  assert.ok(result.metrics);
  assert.ok(result.strata);
  assert.equal(result.metrics.mention.deltaPercentagePoints, 50);
  assert.equal(result.metrics.citation.before.denominator, 1);
  assert.equal(result.metrics.citation.excludedPairs, 1);
  assert.equal(result.metrics.citation.deltaPercentagePoints, 100);
  assert.equal(result.strata.length, 1);
});

test('unmatched contexts cannot manufacture a visibility improvement', () => {
  const changed = copy(after);
  changed.observations[0].language = 'es';
  const result = compareSnapshots(before, changed);
  assert.equal(result.paired, 1);
  assert.equal(result.unmatchedBefore, 1);
  assert.equal(result.unmatchedAfter, 1);
  changed.observations[1].model = 'different-model';
  assert.equal(compareSnapshots(before, changed).metrics, null);
  changed.protocol = 'new-method';
  assert.equal(compareSnapshots(before, changed).comparable, false);
});

test('no answer and collection failure are distinguished from negative answers', () => {
  const sample = copy(before);
  sample.observations[0] = { ...sample.observations[0], outcome: 'no_answer', brandMentioned: null, citations: null };
  sample.observations[1] = { ...sample.observations[1], outcome: 'unavailable', brandMentioned: null, citations: null };
  const summary = summarizeSnapshot(sample);
  assert.equal(summary.noAnswer, 1);
  assert.equal(summary.unavailable, 1);
  assert.equal(summary.mention.rate, null);
  sample.observations[0].brandMentioned = false;
  assert.throws(() => validateSnapshot(sample), /non-answer/);
});

test('host matching is exact, case insensitive and independent of mentions', () => {
  const sample = copy(before);
  sample.observations[0].citations = ['https://example.com.evil.test/', 'https://www.example.com/'];
  sample.observations[1].citations = ['https://EXAMPLE.com/planner'];
  const summary = summarizeSnapshot(sample);
  assert.equal(summary.citation.positive, 1);
  assert.equal(summary.citation.denominator, 2);
});

test('invalid input is rejected instead of silently converted into observations', () => {
  for (const mutate of [
    (s) => { s.observations.push(copy(s.observations[0])); },
    (s) => { delete s.observations[0].brandMentioned; },
    (s) => { s.observations[0].citations = ['javascript:alert(1)']; },
    (s) => { s.observations[0].citations = ['https://user:pass@example.com/']; },
    (s) => { s.observations[0].observedAt = '2026-02-30T12:00:00Z'; },
    (s) => { s.observations[0].source = ''; },
    (s) => { s.hosts = ['example.com/path']; }
  ]) {
    const sample = copy(before); mutate(sample);
    assert.throws(() => validateSnapshot(sample));
  }
  assert.throws(() => compareSnapshots(before, before), /timestamp/);
});

test('empty samples have no measured rate or delta', () => {
  const empty = { ...before, observations: [] };
  assert.equal(summarizeSnapshot(empty).mention.rate, null);
  assert.equal(compareSnapshots(empty, empty).metrics, null);
});

test('bundled CLI works without repository imports and preserves provenance', () => {
  const script = new URL('../../skills/seo-ai-visibility/scripts/ai-observations.mjs', import.meta.url);
  const fixture = new URL('../../fixtures/ai-visibility/before.json', import.meta.url);
  const result = JSON.parse(execFileSync(process.execPath, [script.pathname, '--file', fixture.pathname], { cwd: '/tmp', encoding: 'utf8' }));
  assert.equal(result.ok, true);
  assert.equal(result.observations[0].source, 'synthetic-capture-before-1');
  assert.equal(result.summary.citation.denominator, 1);
  assert.equal(result.findings[0].state, 'not_measured');
});
