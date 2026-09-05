/**
 * Asserts the evidence contract against the JSON the tools actually emit, not
 * against their source. A type only checks what was written; this checks what a
 * skill will really receive.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVIDENCE_STATES } from '../../src/lib/cli.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const execFileAsync = promisify(execFile);
const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

// Every entrypoint, with a fixture that exercises it. A tool with no invocation
// here is a tool whose output contract nothing verifies.
const invocations = [
  ['ai-observations', ['--file', 'fixtures/ai-visibility/before.json']],
  ['ai-observations', ['--before', 'fixtures/ai-visibility/before.json', '--after', 'fixtures/ai-visibility/after.json']],
  ['page-signals', ['--file', 'fixtures/html/problematic-page.html']],
  ['page-signals', ['--file', 'fixtures/html/healthy-page.html']],
  ['page-signals', ['--file', 'fixtures/html/conflicting-signals.html']],
  ['schema-check', ['--file', 'fixtures/schema/problematic.jsonld']],
  ['schema-check', ['--file', 'fixtures/schema/valid.jsonld']],
  ['crawl-normalize', ['--file', 'fixtures/crawl/crawl-sample.csv']],
  ['duplicate-metadata', ['--file', 'fixtures/crawl/crawl-sample.csv']],
  ['link-graph', ['--file', 'fixtures/links/edges.csv']],
  ['redirect-map-validate', ['--file', 'fixtures/migration/mapping.csv']],
  ['sitemap-diff', ['--before', 'fixtures/migration/before.csv', '--after', 'fixtures/migration/after.csv']],
  ['migration-compare', ['--before', 'fixtures/migration/before.csv', '--after', 'fixtures/migration/after.csv', '--mapping', 'fixtures/migration/mapping.csv']],
  ['hreflang-check', ['--file', 'fixtures/hreflang/pages.json']],
  ['sitemap', ['--file', 'fixtures/sitemap/sitemap.xml']],
  ['robots', ['--file', 'fixtures/robots/robots.txt']]
];

const run = async (tool, args) => {
  const { stdout } = await execFileAsync(process.execPath, [join('src', 'evidence', `${tool}.mjs`), ...args], { cwd: root });
  return JSON.parse(stdout);
};

// http-trace cannot be exercised offline against a fixture; it is covered instead by
// the network-refusal test below, which asserts the same envelope on its error path.
const networkOnly = new Set(['http-trace']);

test('every entrypoint has at least one contract invocation', async () => {
  const map = JSON.parse(await readFile(join(root, 'shared', 'skill-scripts.json'), 'utf8'));
  const exercised = new Set(invocations.map(([tool]) => tool));
  for (const id of Object.keys(map.entrypoints)) {
    assert.ok(exercised.has(id) || networkOnly.has(id), `${id} has no evidence-contract invocation`);
  }
});

test('a tool that ran exits zero even when the data has defects', async () => {
  // Exit codes carried the same conflation as `ok`: a redirect loop made the tool
  // look like it had crashed to any shell or CI step calling it.
  const { stdout } = await execFileAsync(process.execPath,
    [join('src', 'evidence', 'redirect-map-validate.mjs'), '--file', join('fixtures', 'migration', 'broken-mapping.csv')],
    { cwd: root });
  const output = JSON.parse(stdout);
  assert.equal(output.valid, false);
  assert.ok(output.findings.length > 0);
});

test('every tool emits the evidence envelope', async () => {
  for (const [tool, args] of invocations) {
    const output = await run(tool, args);
    assert.equal(output.tool, tool, `${tool}: wrong or missing tool name`);
    assert.equal(output.ok, true, `${tool}: ok must report that the tool completed`);
    assert.ok(Array.isArray(output.sources), `${tool}: sources must always be an array`);
    assert.ok(Array.isArray(output.findings), `${tool}: findings must always be present`);
    for (const source of output.sources) {
      assert.ok(['file', 'url'].includes(source.kind), `${tool}: source kind ${source.kind}`);
    }
  }
});

test('every finding carries id, a valid evidence state and a valid severity', async () => {
  for (const [tool, args] of invocations) {
    const output = await run(tool, args);
    for (const finding of output.findings) {
      assert.ok(typeof finding.id === 'string' && finding.id.length > 0, `${tool}: finding without id`);
      assert.ok(EVIDENCE_STATES.includes(finding.state), `${tool}/${finding.id}: invalid state ${finding.state}`);
      assert.ok(SEVERITIES.includes(finding.severity), `${tool}/${finding.id}: invalid severity ${finding.severity}`);
    }
  }
});

test('ok reports completion, never data quality', async () => {
  // A redirect map full of defects is still a successful run. Conflating the two
  // makes a data problem indistinguishable from a crash.
  const broken = join(root, 'fixtures', 'migration', 'broken-mapping.csv');
  const output = await run('redirect-map-validate', ['--file', broken]);
  assert.equal(output.ok, true, 'a tool that ran must report ok:true even with findings');
  assert.equal(output.valid, false, 'data quality belongs in tool-specific fields');
  assert.ok(output.findings.length > 0, 'the defects must surface as findings');
  assert.ok(output.findings.some((finding) => finding.severity === 'critical'), 'a redirect loop must be critical');
});

test('a failure emits the same envelope shape', async () => {
  await assert.rejects(async () => {
    await execFileAsync(process.execPath, [join('src', 'evidence', 'page-signals.mjs'), '--file', 'does-not-exist.html'], { cwd: root });
  }, (/** @type {any} */ error) => {
    const output = JSON.parse(error.stdout);
    assert.equal(output.tool, 'page-signals');
    assert.equal(output.ok, false);
    assert.ok(Array.isArray(output.sources) && Array.isArray(output.findings), 'error envelope keeps the same shape');
    assert.ok(typeof output.error === 'string' && output.error.length > 0);
    return true;
  });
});

test('network tools refuse private and non-http targets before any request', async () => {
  for (const target of ['file:///etc/passwd', 'http://127.0.0.1/', 'http://user:pass@example.com/']) {
    await assert.rejects(async () => {
      await execFileAsync(process.execPath, [join('src', 'evidence', 'http-trace.mjs'), '--url', target], { cwd: root });
    }, (/** @type {any} */ error) => {
      const output = JSON.parse(error.stdout);
      assert.equal(output.ok, false);
      assert.equal(output.tool, 'http-trace');
      return true;
    });
  }
});

// ------------------------------------------------- capability regression tests
// Each of these guards a defect found in review: a tool that claimed a capability
// its output did not deliver.

test('hreflang reciprocity is judged per language, not by href alone', async () => {
  const output = await run('hreflang-check', ['--file', join('fixtures', 'hreflang', 'pages.json')]);
  // The German page returns only an x-default pointing at the English URL, which must
  // not satisfy the missing German-to-English return link.
  assert.ok(output.findings.some((finding) => finding.id === 'hreflang-return-link-missing'),
    'an x-default must not satisfy a missing language return link');
  assert.equal(output.ok, true, 'a defective cluster is still a successful run');
  assert.equal(output.valid, false, 'data quality belongs in tool-specific fields');
});

test('schema-check accepts HTML as its usage promises, and survives malformed JSON', async () => {
  const html = await run('schema-check', ['--file', join('fixtures', 'html', 'healthy-page.html')]);
  assert.equal(html.input, 'html');
  assert.ok(html.blocks > 0, 'JSON-LD must be extracted from an HTML page');
  assert.ok(html.entries > 0);

  // A malformed block must produce a finding, never an aborted envelope.
  const broken = await run('schema-check', ['--file', join('fixtures', 'html', 'problematic-page.html')]);
  assert.equal(broken.ok, true, 'malformed markup must not break the envelope');
  assert.ok(broken.findings.some((finding) => finding.id === 'invalid-json'));
});

test('sitemap parsing extracts URLs from CSV rows, not whole rows', async () => {
  const output = await run('sitemap', ['--file', join('fixtures', 'migration', 'before.csv')]);
  assert.equal(output.kind, 'csv');
  assert.ok(output.urls.length > 0);
  for (const url of output.urls) {
    assert.doesNotMatch(url, /,/u, `a CSV row leaked into the URL list: ${url}`);
    assert.match(url, /^https?:\/\//u);
  }
  const diff = await run('sitemap-diff', ['--before', join('fixtures', 'migration', 'before.csv'), '--after', join('fixtures', 'migration', 'after.csv')]);
  for (const url of [...diff.added, ...diff.removed]) assert.doesNotMatch(url, /,/u);
});

test('page-signals delivers the image signals its description promises', async () => {
  const output = await run('page-signals', ['--file', join('fixtures', 'html', 'problematic-page.html')]);
  assert.ok(output.signals.images, 'images must be extracted');
  assert.ok(output.signals.images.count > 0, 'the fixture must exercise image extraction');
  assert.ok(output.findings.some((finding) => finding.id === 'image-missing-alt'));
  // An empty alt is a deliberate decorative signal, reported separately and lower.
  const empty = output.findings.find((finding) => finding.id === 'image-empty-alt');
  assert.ok(empty && empty.severity === 'info');
});

test('every documented capability keyword appears in the tool output', async () => {
  // A summary that promises a signal the tool never emits is a contract lie.
  const map = JSON.parse(await readFile(join(root, 'shared', 'skill-scripts.json'), 'utf8'));
  const promises = { 'page-signals': ['title', 'canonical', 'hreflang', 'links', 'images', 'jsonLd'] };
  for (const [tool, keys] of Object.entries(promises)) {
    assert.ok(map.entrypoints[tool], `${tool} is not a known entrypoint`);
    const output = await run(tool, ['--file', join('fixtures', 'html', 'healthy-page.html')]);
    for (const key of keys) assert.ok(key in output.signals, `${tool}: promised signal "${key}" is absent from the output`);
  }
});

test('network flags in the entrypoint map match what the tools actually do', async () => {
  const map = JSON.parse(await readFile(join(root, 'shared', 'skill-scripts.json'), 'utf8'));
  const seen = { network: 0, offline: 0 };
  for (const [id, entry] of Object.entries(map.entrypoints)) {
    const code = await readFile(join(root, 'src', 'evidence', `${id}.mjs`), 'utf8');
    const canReachNetwork = /\breadSource\b|\bfetchText\b/u.test(code);
    assert.equal(entry.network, canReachNetwork,
      `${id}: network flag is ${entry.network} but the source ${canReachNetwork ? 'can' : 'cannot'} make requests`);
    if (canReachNetwork) assert.match(entry.usage, /--url/u, `${id}: reaches the network but its usage never shows --url`);
    seen[canReachNetwork ? 'network' : 'offline'] += 1;
  }
  // Prove both branches ran. A conditional assertion that never fires proves nothing.
  assert.ok(seen.network > 0 && seen.offline > 0, `both kinds must be exercised, saw ${JSON.stringify(seen)}`);
});

test('hreflang checks x-default presence, duplication and cluster consistency', async () => {
  // The summary claimed x-default coverage while the code only excluded it from the
  // reciprocity test. Claiming a capability the output never delivers is the defect.
  const conflict = await run('hreflang-check', ['--file', join('fixtures', 'hreflang', 'x-default-conflict.json')]);
  assert.ok(conflict.findings.some((finding) => finding.id === 'hreflang-multiple-x-default'));
  assert.ok(conflict.findings.some((finding) => finding.id === 'hreflang-x-default-inconsistent'));
  assert.equal(conflict.valid, false);
  assert.ok(conflict.xDefault, 'the x-default state must be reported, not only judged');

  // Present-but-invalid is not absent. A page declaring two x-defaults still declared
  // them, so the absence finding must not fire and the observed count must show them.
  assert.ok(conflict.findings.every((finding) => finding.id !== 'hreflang-x-default-absent'),
    'a cluster that declared x-defaults must never be reported as having none');
  assert.ok(conflict.xDefault.pagesDeclaring > 0, 'observed declarations must be counted');
  assert.ok(conflict.xDefault.usable <= conflict.xDefault.pagesDeclaring, 'usable cannot exceed observed');

  // A target outside the supplied set is unknown, not wrong. Asserted unconditionally:
  // a conditional assertion here would pass silently if the fixture stopped producing
  // the finding, which is exactly how this check could rot.
  const outside = conflict.findings.find((finding) => finding.id === 'hreflang-x-default-target-not-in-input');
  assert.ok(outside, 'the fixture must exercise an x-default target outside the supplied set');
  assert.equal(outside.state, 'not_available');
  assert.equal(outside.severity, 'medium');

  // One defect must not be reported twice: x-default has its own checks and must not
  // also travel through the generic reciprocity loop.
  const generic = conflict.findings.filter((finding) => finding.id === 'hreflang-target-not-in-input');
  assert.equal(generic.length, 0, 'an x-default target must not also raise the generic target finding');

  // x-default is optional, so genuine absence is information, never a failure.
  const none = await run('hreflang-check', ['--file', join('fixtures', 'hreflang', 'pages.json')]);
  assert.ok(none.findings.every((finding) => finding.id !== 'hreflang-multiple-x-default'));
});

test('the eval harness reports provider load failures on the documented contract', async () => {
  // Loading the provider is part of the provider contract, so a missing module must
  // report like an execution failure instead of leaking a module-resolution stack.
  const failure = await execFileAsync(process.execPath, ['evals/run.mjs', '--json'], {
    cwd: root, env: { ...process.env, SEO_EVAL_PROVIDER: 'missing-provider' }
  }).then(() => null, (/** @type {any} */ error) => error);
  assert.ok(failure, 'a missing provider must not succeed');
  assert.equal(failure.code, 2, 'a provider failure exits 2, not 1');
  const report = JSON.parse(failure.stderr);
  assert.equal(report.ok, false);
  assert.equal(report.stage, 'provider');
  assert.match(report.error, /Cannot load provider/u);

  // A working provider still exits zero even when behavioural cases fail.
  const { stdout } = await execFileAsync(process.execPath, ['evals/run.mjs', '--json'], {
    cwd: root, env: { ...process.env, SEO_EVAL_PROVIDER: 'echo' }
  });
  assert.equal(JSON.parse(stdout).ok, true);
});

test('a provider that breaks its contract fails as infrastructure, not as a result', async () => {
  // A model answering badly is a result. A provider that cannot answer is not, and
  // must never be scored as one.
  const providerDir = join(root, 'evals', 'providers');
  const cases = [
    { file: 'returns-undefined.mjs', source: 'export default async function () { return undefined; }', expected: /requires a string/u },
    { file: 'returns-object.mjs', source: 'export default async function () { return { text: "hi" }; }', expected: /requires a string/u },
    { file: 'throws.mjs', source: 'export default async function () { throw new Error("upstream is down"); }', expected: /upstream is down/u }
  ];
  for (const { file, source, expected } of cases) {
    const path = join(providerDir, file);
    await writeFile(path, `${source}\n`);
    try {
      const failure = await execFileAsync(process.execPath, ['evals/run.mjs', '--suite', 'routing', '--json'], {
        cwd: root, env: { ...process.env, SEO_EVAL_PROVIDER: file.replace('.mjs', '') }
      }).then(() => null, (/** @type {any} */ error) => error);
      assert.ok(failure, `${file}: a broken provider must not succeed`);
      assert.equal(failure.code, 2, `${file}: a provider failure exits 2`);
      const report = JSON.parse(failure.stderr);
      assert.equal(report.stage, 'provider');
      assert.match(report.error, expected);
    } finally {
      await rm(path, { force: true });
    }
  }
});

test('the README shows output the tools actually produce', async () => {
  // A README that drifts from the tools is the same defect this pack refuses to make
  // in its own findings: stating something without evidence. Every finding id in a
  // documented JSON block must still be producible by the tool it belongs to.
  const readme = await readFile(join(root, 'README.md'), 'utf8');
  const blocks = [...readme.matchAll(/```json\n([\s\S]*?)```/gu)].map((match) => match[1]);
  const documented = blocks
    .map((block) => { try { return JSON.parse(block); } catch { return null; } })
    .filter((value) => value && typeof value.tool === 'string');
  assert.ok(documented.length >= 2, 'the README must show real tool output');

  const produced = {
    'redirect-map-validate': await run('redirect-map-validate', ['--file', join('fixtures', 'migration', 'broken-mapping.csv')]),
    'page-signals': await run('page-signals', ['--file', join('fixtures', 'html', 'problematic-page.html')])
  };

  for (const block of documented) {
    const actual = produced[block.tool];
    assert.ok(actual, `README documents unknown tool ${block.tool}`);
    assert.equal(block.ok, actual.ok, `${block.tool}: README shows ok=${block.ok}, the tool returns ${actual.ok}`);
    const actualIds = new Set(actual.findings.map((finding) => finding.id));
    for (const finding of block.findings ?? []) {
      assert.ok(actualIds.has(finding.id), `${block.tool}: README shows finding "${finding.id}" that the tool no longer produces`);
      const match = actual.findings.find((candidate) => candidate.id === finding.id);
      assert.equal(match.severity, finding.severity, `${block.tool}/${finding.id}: severity drifted from the README`);
      assert.equal(match.state, finding.state, `${block.tool}/${finding.id}: evidence state drifted from the README`);
    }
  }
});
