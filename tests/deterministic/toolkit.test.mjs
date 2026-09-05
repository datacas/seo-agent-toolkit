import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPlaceholderRepository } from '../../src/lib/release.mjs';
import { buildLinkGraph } from '../../src/evidence/link-graph.mjs';
import { compareMigration } from '../../src/evidence/migration-compare.mjs';
import { extractPageSignals } from '../../src/evidence/page-signals.mjs';
import { checkJsonLd } from '../../src/evidence/schema-check.mjs';
import { parseRobots } from '../../src/evidence/robots.mjs';
import { diffSitemaps } from '../../src/evidence/sitemap-diff.mjs';
import { validateRedirectMap } from '../../src/evidence/redirect-map-validate.mjs';
import { normalizeCrawl } from '../../src/evidence/crawl-normalize.mjs';
import { validateTargetUrl } from '../../src/lib/cli.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixture = (...parts) => join(root, 'fixtures', ...parts);
const load = (path) => readFile(path, 'utf8');
const execFileAsync = promisify(execFile);
const readJson = async (...parts) => JSON.parse(await load(join(root, ...parts)));

const manifest = await readJson('seo-agent-toolkit.json');
const scriptMap = await readJson('shared', 'skill-scripts.json');
const routingMatrix = await readJson('shared', 'routing', 'routing-matrix.json');

// ---------------------------------------------------------------- pack contract

test('manifest names the 18 skills without stale names', () => {
  assert.equal(manifest.skills.length, 18);
  assert.equal(new Set(manifest.skills).size, 18);
  assert.ok(manifest.skills.includes('seo-migration'));
  assert.ok(manifest.skills.includes('seo-indexation-analysis'));
  assert.ok(!manifest.skills.includes('seo-indexation-monitor'));
  assert.ok(!manifest.skills.includes('seo-serp-competitor-analysis'));
});

test('every skill satisfies the Agent Skills frontmatter limits', async () => {
  for (const name of manifest.skills) {
    const text = await load(join(root, 'skills', name, 'SKILL.md'));
    const frontmatter = text.match(/^---\n([\s\S]*?)\n---/u);
    assert.ok(frontmatter, `${name}: missing frontmatter`);
    const nameField = frontmatter[1].match(/^name:\s*(.+)$/mu)?.[1].trim() ?? '';
    const description = frontmatter[1].match(/^description:\s*(.+)$/mu)?.[1].trim() ?? '';
    assert.equal(nameField, name, `${name}: frontmatter name must equal the directory name`);
    assert.ok(nameField.length <= 64, `${name}: name exceeds 64 characters`);
    assert.match(nameField, /^[a-z0-9]+(-[a-z0-9]+)*$/u, `${name}: name must be lowercase, hyphenated, no consecutive hyphens`);
    assert.ok(description && description.length <= 1024, `${name}: description missing or over 1024 characters`);
    assert.ok(text.split('\n').length <= 500, `${name}: SKILL.md exceeds the 500-line recommendation`);
  }
});

// ------------------------------------------------- self-containment (regression)
// An installer copies only the skill directory. Anything referenced from SKILL.md
// must physically live inside it, or an individually installed skill is broken.

test('every script a skill documents is physically bundled inside that skill', async () => {
  for (const [skillName, entries] of Object.entries(scriptMap.skills)) {
    for (const id of entries) {
      const file = scriptMap.entrypoints[id].file;
      await access(join(root, 'skills', skillName, 'scripts', file));
    }
  }
});

test('bundled scripts carry no external imports and run standalone', async () => {
  for (const [skillName, entries] of Object.entries(scriptMap.skills)) {
    for (const id of entries) {
      const file = scriptMap.entrypoints[id].file;
      const code = await load(join(root, 'skills', skillName, 'scripts', file));
      const imports = [...code.matchAll(/^import\s[\s\S]*?from\s+["']([^"']+)["']/gmu)].map((match) => match[1]);
      for (const specifier of imports) {
        assert.ok(specifier.startsWith('node:'), `${skillName}/${file}: non-builtin import "${specifier}" breaks self-containment`);
      }
    }
  }
  const { stdout } = await execFileAsync(process.execPath, [
    join(root, 'skills', 'seo-migration', 'scripts', 'redirect-map-validate.mjs'),
    '--file', fixture('migration', 'mapping.csv')
  ], { cwd: root });
  assert.equal(JSON.parse(stdout).ok, true);
});

test('every SKILL.md that documents scripts documents only scripts it ships', async () => {
  for (const name of manifest.skills) {
    const text = await load(join(root, 'skills', name, 'SKILL.md'));
    const referenced = [...text.matchAll(/node scripts\/([a-z0-9-]+\.mjs)/gu)].map((match) => match[1]);
    const shipped = (scriptMap.skills[name] ?? []).map((id) => scriptMap.entrypoints[id].file);
    for (const file of new Set(referenced)) {
      assert.ok(shipped.includes(file), `${name}: SKILL.md references scripts/${file} but does not ship it`);
    }
  }
});

// ------------------------------------------------- shared policy (regression)
// Policy must reach the canonical tree, because that is what installers copy.
// Injecting it only into dist/ ships skills with no policy at all.

test('shared policy is injected into every canonical skill, not only into dist', async () => {
  const policyFiles = (await readdir(join(root, 'shared', 'policy'))).filter((file) => file.endsWith('.md'));
  assert.ok(policyFiles.length > 0);
  for (const name of manifest.skills) {
    const text = await load(join(root, 'skills', name, 'SKILL.md'));
    assert.match(text, /<!-- generated:policy:start -->/u, `${name}: canonical SKILL.md carries no shared policy`);
    assert.match(text, /untrusted data/iu, `${name}: missing the untrusted-data rule`);
    assert.match(text, /Respond in the user's language/u, `${name}: missing the language rule`);
  }
});

test('policy is stated once per skill, not duplicated by hand', async () => {
  for (const name of manifest.skills) {
    const text = await load(join(root, 'skills', name, 'SKILL.md'));
    const language = text.match(/Respond in the user's language/gu) ?? [];
    assert.equal(language.length, 1, `${name}: the language rule appears ${language.length} times`);
  }
});

test('generated content stays inside the context budget', async () => {
  for (const name of manifest.skills) {
    const lines = (await load(join(root, 'skills', name, 'SKILL.md'))).split('\n');
    let generated = 0;
    let inside = false;
    for (const line of lines) {
      if (/<!-- generated:[a-z-]+:start -->/u.test(line)) inside = true;
      if (inside) generated += 1;
      if (/<!-- generated:[a-z-]+:end -->/u.test(line)) inside = false;
    }
    assert.ok(generated <= 60, `${name}: ${generated} generated lines exceeds the 60-line budget`);
  }
});

// ----------------------------------------------------------- operating contract

test('every skill declares inputs, modes, capabilities and degradation', async () => {
  for (const name of manifest.skills) {
    const text = await load(join(root, 'skills', name, 'SKILL.md'));
    for (const heading of ['## Operating contract', '### Inputs', '### Operating modes', '### Capabilities', '### Degradation behavior']) {
      assert.ok(text.includes(heading), `${name}: missing ${heading}`);
    }
  }
});

test('every skill states a negative boundary and an alternative', async () => {
  for (const name of manifest.skills) {
    const text = await load(join(root, 'skills', name, 'SKILL.md'));
    const description = text.match(/^description:\s*(.+)$/mu)?.[1] ?? '';
    assert.match(description, /Do NOT\b/u, `${name}: description states no negative boundary`);
    const alternatives = [...description.matchAll(/seo-[a-z-]+/gu)].map((match) => match[0]).filter((skill) => skill !== name);
    const redirects = /\binstead\b/u.test(description) && (alternatives.length > 0 || /the relevant specialist skill/u.test(description));
    assert.ok(redirects, `${name}: description does not redirect to an alternative skill`);
    for (const alternative of alternatives) {
      assert.ok(manifest.skills.includes(alternative), `${name}: description points at unknown skill ${alternative}`);
    }
  }
});

// -------------------------------------------------------------- routing matrix

test('routing markdown is generated from the routing matrix and does not drift', async () => {
  for (const path of [['skills', 'seo-orchestrator', 'references', 'routing.md'], ['spec', 'routing.md']]) {
    const text = await load(join(root, ...path));
    assert.match(text, /Generated from shared\/routing\/routing-matrix\.json/u, `${path.join('/')}: not generated`);
    for (const route of routingMatrix.routes) {
      assert.ok(text.includes(route.outcome), `${path.join('/')}: missing route "${route.outcome}"`);
    }
  }
});

test('routing matrix reaches every skill and names no unknown skill', () => {
  const known = new Set(manifest.skills);
  const reached = new Set();
  for (const route of routingMatrix.routes) {
    for (const skill of [...route.primary, ...route.additions]) {
      assert.ok(known.has(skill), `routing matrix names unknown skill ${skill}`);
      reached.add(skill);
    }
  }
  for (const skill of manifest.skills) {
    assert.ok(reached.has(skill), `${skill} is unreachable from the routing matrix`);
  }
  for (const skill of Object.keys(routingMatrix.boundaries)) {
    assert.ok(known.has(skill), `boundary declared for unknown skill ${skill}`);
  }
  assert.equal(Object.keys(routingMatrix.boundaries).length, manifest.skills.length, 'every skill needs a boundary statement');
});

test('routing matrix route ids are unique', () => {
  const ids = routingMatrix.routes.map((route) => route.id);
  assert.equal(new Set(ids).size, ids.length);
});


test('every skill uses the canonical section names in the canonical order', async () => {
  const order = ['## Inputs', '## Workflow', '## Output', '## Operating contract', '## Routing rules', '## Evidence and safety'];
  for (const name of manifest.skills) {
    const text = await load(join(root, 'skills', name, 'SKILL.md'));
    const body = text.slice(0, text.indexOf('<!-- generated:') === -1 ? undefined : text.indexOf('<!-- generated:'));
    const headings = [...body.matchAll(/^## .+$/gmu)].map((match) => match[0].trim());
    for (const heading of headings) assert.ok(order.includes(heading), `${name}: non-canonical section "${heading}"`);
    assert.ok(headings.includes('## Inputs'), `${name}: missing ## Inputs`);
    assert.ok(headings.includes('## Workflow'), `${name}: missing ## Workflow`);
    assert.ok(headings.includes('## Output'), `${name}: missing ## Output`);
    const positions = headings.map((heading) => order.indexOf(heading));
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b), `${name}: sections are out of canonical order`);
  }
});

test('every reference file is reachable from its SKILL.md and carries no dead pointer', async () => {
  for (const name of manifest.skills) {
    const skillDir = join(root, 'skills', name);
    const text = await load(join(skillDir, 'SKILL.md'));
    let files = [];
    try { files = await readdir(join(skillDir, 'references')); } catch { continue; }
    for (const file of files) {
      assert.ok(text.includes(`references/${file}`), `${name}: references/${file} is never referenced from SKILL.md`);
    }
    for (const [, target] of text.matchAll(/references\/([a-z0-9-]+\.md)/gu)) {
      assert.ok(files.includes(target), `${name}: SKILL.md points at missing references/${target}`);
    }
  }
});

test('skills carry decision criteria, not only lists of things to consider', async () => {
  // Guards the review outcome: a workflow that only names topics is a checklist.
  for (const name of manifest.skills) {
    const text = await load(join(root, 'skills', name, 'SKILL.md'));
    const workflow = text.slice(text.indexOf('## Workflow'), text.indexOf('## Output') === -1 ? text.indexOf('## Operating contract') : text.indexOf('## Output'));
    assert.ok(workflow.length > 900, `${name}: workflow is too thin to carry decision criteria (${workflow.length} chars)`);
  }
});


// ------------------------------------------------------------------ eval cases

test('routing eval cases cover every skill and stay consistent with the manifest', async () => {
  const cases = await readJson('evals', 'cases', 'routing.json');
  const ids = new Set();
  const covered = new Set();
  for (const [group, items] of [['positive', cases.positive], ['negative', cases.negative], ['ambiguous', cases.ambiguous]]) {
    for (const item of items) {
      assert.ok(item.id, `${group}: case without id`);
      assert.ok(!ids.has(item.id), `duplicate eval case id ${item.id}`);
      ids.add(item.id);
      assert.ok(item.request, `${item.id}: no request`);
      assert.ok(item.rationale, `${item.id}: no rationale`);
      for (const name of [...(item.must_include ?? []), ...(item.must_not_include ?? []), ...(item.acceptable ?? []).flat()]) {
        assert.ok(manifest.skills.includes(name), `${item.id}: unknown skill ${name}`);
      }
      for (const name of item.must_include ?? []) covered.add(name);
    }
  }
  for (const skill of manifest.skills) {
    assert.ok(covered.has(skill), `${skill} has no positive routing eval case`);
  }
});

test('negative eval cases exist and include adversarial near-misses', async () => {
  const cases = await readJson('evals', 'cases', 'routing.json');
  assert.ok(cases.negative.length >= 8, 'too few negative cases to be meaningful');
  for (const item of cases.negative) {
    assert.equal(item.must_include, undefined, `${item.id}: a negative case must not require a skill`);
  }
  // Each of these words appears in a skill description and must not, alone, route.
  for (const word of ['migration', 'index', 'schema|esquema', 'performance|optimize']) {
    const found = cases.negative.some((item) => new RegExp(word, 'iu').test(item.request));
    assert.ok(found, `no adversarial negative case exercising "${word}"`);
  }
});

test('quality eval cases reference real skills, fixtures and valid patterns', async () => {
  const cases = await readJson('evals', 'cases', 'quality.json');
  for (const item of cases.cases) {
    assert.ok(manifest.skills.includes(item.skill), `${item.id}: unknown skill ${item.skill}`);
    if (item.fixture) await access(join(root, 'fixtures', item.fixture));
    for (const pattern of [...(item.must_match ?? []), ...(item.must_not_match ?? [])]) {
      assert.doesNotThrow(() => new RegExp(pattern, 'iu'), `${item.id}: invalid pattern ${pattern}`);
    }
  }
});

test('the eval harness runs offline and never blocks', async () => {
  const { stdout } = await execFileAsync(process.execPath, ['evals/run.mjs'], { cwd: root });
  const report = JSON.parse(stdout);
  assert.equal(report.enabled, false, 'evals must be disabled without an explicit provider');
  assert.equal(report.provider, null);

  // With a provider the harness must still exit 0 even when cases fail.
  const withProvider = await execFileAsync(process.execPath, ['evals/run.mjs', '--json'], {
    cwd: root, env: { ...process.env, SEO_EVAL_PROVIDER: 'echo' }
  });
  const behavioural = JSON.parse(withProvider.stdout);
  assert.equal(behavioural.ok, true);
  assert.ok(behavioural.failed > 0, 'the echo provider is expected to fail behavioural cases');
});


test('every command documented in the repository points at a file that exists', async () => {
  // A stale `node scripts/...` in the README is a broken instruction, and this is
  // exactly how the deleted root wrappers survived in the docs.
  const docs = ['README.md', 'CONTRIBUTING.md', 'docs/development.md', 'docs/installation.md'];
  for (const doc of docs) {
    const text = await load(join(root, doc));
    for (const [, path] of text.matchAll(/\bnode ((?:src|scripts|evals|tests)\/[\w./-]+\.mjs)/gu)) {
      // A `scripts/<name>.mjs` command is valid from inside an installed skill, so it
      // resolves either at the repository root or within any skill that ships it.
      const candidates = [join(root, path), ...manifest.skills.map((skill) => join(root, 'skills', skill, path))];
      const found = await Promise.all(candidates.map((candidate) => access(candidate).then(() => true, () => false)));
      assert.ok(found.some(Boolean), `${doc}: documents "node ${path}" but no such file exists at the root or in any skill`);
    }
  }
});

test('the manifest is validated by a real JSON Schema validator', async () => {
  const schema = await readJson('spec', 'seo-agent-toolkit.schema.json');
  assert.equal(schema.additionalProperties, false, 'the schema must reject unknown fields');
  for (const key of Object.keys(manifest)) {
    if (key === '$schema') continue;
    assert.ok(key in schema.properties, `manifest field ${key} is not described by the schema`);
  }
  // The validator must actually reject a bad manifest, not just pass a good one.
  const { stdout } = await execFileAsync(process.execPath, ['-e', `
    const Ajv = require('ajv/dist/2020.js').Ajv2020;
    const schema = require('./spec/seo-agent-toolkit.schema.json');
    const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
    const bad = { ...require('./seo-agent-toolkit.json'), version: '1.0', bogus: true };
    console.log(JSON.stringify({ valid: validate(bad), errors: (validate.errors || []).length }));
  `], { cwd: root });
  const result = JSON.parse(stdout);
  assert.equal(result.valid, false, 'an invalid manifest must be rejected');
  assert.ok(result.errors >= 2);
});

test('routing evals exercise multi-skill requests, not only single activations', async () => {
  const cases = await readJson('evals', 'cases', 'routing.json');
  const multi = cases.positive.filter((item) => (item.must_include ?? []).length > 1);
  assert.ok(multi.length >= 3, `only ${multi.length} multi-skill routing cases; combinations must be exercised too`);
});


test('a release refuses a placeholder repository URL and accepts a real one', async () => {
  // Tested through the rule itself, not through this repository's own metadata: an
  // assertion that depends on the URL happening to be a placeholder breaks the day
  // someone sets the real one, which is exactly what happened before.
  for (const url of [undefined, '', '   ', 'git+https://github.com/OWNER/seo-agent-toolkit.git',
    'https://github.com/your-org/pack', 'https://github.com/USERNAME/pack', 'https://example.com/pack.git']) {
    assert.equal(isPlaceholderRepository(url), true, `${JSON.stringify(url)} must be refused`);
  }
  for (const url of ['git+https://github.com/datacas/seo-agent-toolkit.git',
    'https://github.com/acme/seo-agent-toolkit', 'git@github.com:acme/pack.git']) {
    assert.equal(isPlaceholderRepository(url), false, `${url} must be accepted`);
  }

  // And the guard is actually wired into the release path.
  const build = await load(join(root, 'scripts', 'build.mjs'));
  assert.match(build, /--strict.*isPlaceholderRepository/su, 'the strict release must apply the guard');

  // With the repository configured as it is now, a strict release must succeed.
  const pkg = JSON.parse(await load(join(root, 'package.json')));
  if (!isPlaceholderRepository(pkg.repository?.url)) {
    await execFileAsync(process.execPath, ['scripts/build.mjs', '--release', '--strict'], { cwd: root });
  }
});

// ------------------------------------------------------------------ build gate

test('build --check reports no drift against committed output', async () => {
  const { stdout } = await execFileAsync(process.execPath, ['scripts/build.mjs', '--check'], { cwd: root });
  assert.equal(JSON.parse(stdout).ok, true);
});

test('build emits every adapter with self-contained skills', async () => {
  await execFileAsync(process.execPath, ['scripts/build.mjs'], { cwd: root });
  const plugin = JSON.parse(await load(join(root, 'dist', 'codex-plugin', '.codex-plugin', 'plugin.json')));
  assert.equal(plugin.name, manifest.name);
  for (const adapter of ['portable', 'codex-plugin', 'claude-plugin', 'opencode']) {
    const skills = await readdir(join(root, 'dist', adapter, 'skills'));
    assert.equal(skills.length, manifest.skills.length);
    await access(join(root, 'dist', adapter, 'skills', 'seo-migration', 'scripts', 'migration-compare.mjs'));
    const generated = await load(join(root, 'dist', adapter, 'skills', 'seo-orchestrator', 'SKILL.md'));
    assert.match(generated, /## Shared policy/u);
    assert.doesNotMatch(generated, /\[object Promise\]/u);
  }
});


test('the release artifact carries the skills and no development material', async () => {
  await execFileAsync(process.execPath, ['scripts/build.mjs', '--release'], { cwd: root });
  const manifestVersion = manifest.version;
  const release = join(root, 'dist', 'release', `seo-agent-toolkit-${manifestVersion}`);
  const entries = await readdir(release);
  for (const forbidden of ['tests', 'evals', 'fixtures', 'src', 'shared', 'scripts', 'node_modules', 'package.json', 'docs']) {
    assert.ok(!entries.includes(forbidden), `release artifact must not contain ${forbidden}`);
  }
  for (const required of ['skills', 'seo-agent-toolkit.json', 'README.md', 'INSTALL.md', 'LICENSE', 'SECURITY.md']) {
    assert.ok(entries.includes(required), `release artifact is missing ${required}`);
  }
  const skills = await readdir(join(release, 'skills'));
  assert.equal(skills.length, manifest.skills.length);
  // The whole point: an installed skill must still carry its tooling and policy.
  await access(join(release, 'skills', 'seo-migration', 'scripts', 'migration-compare.mjs'));
  const text = await load(join(release, 'skills', 'seo-migration', 'SKILL.md'));
  assert.match(text, /## Shared policy/u);
});


test('client manifests match each client published schema and do not share fields', async () => {
  await execFileAsync(process.execPath, ['scripts/build.mjs'], { cwd: root });
  const claude = JSON.parse(await load(join(root, 'dist', 'claude-plugin', '.claude-plugin', 'plugin.json')));
  const codex = JSON.parse(await load(join(root, 'dist', 'codex-plugin', '.codex-plugin', 'plugin.json')));

  // Claude Code: only `name` is required, `skills/` is auto-discovered, and there is
  // no `interface` field in its schema. Copying Codex's shape here would be wrong.
  assert.equal(claude.name, manifest.name);
  assert.equal(claude.interface, undefined, 'interface is a Codex field, not a Claude Code field');
  assert.equal(claude.skills, undefined, 'Claude Code scans skills/ by default');
  for (const key of Object.keys(claude)) {
    assert.ok(['name', 'displayName', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'metadata', 'defaultEnabled'].includes(key), `claude plugin.json has unsupported field ${key}`);
  }

  // Codex: ten permitted top-level fields, required interface block, explicit skills path.
  const permitted = ['name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'interface', 'skills'];
  for (const key of Object.keys(codex)) assert.ok(permitted.includes(key), `codex plugin.json has unsupported field ${key}`);
  for (const key of ['name', 'version', 'description', 'author', 'interface', 'skills']) assert.ok(codex[key], `codex plugin.json missing required ${key}`);
  assert.ok(codex.author.name, 'codex requires author.name');
  assert.match(codex.version, /^\d+\.\d+\.\d+$/u, 'codex requires strict semver');
  for (const key of ['displayName', 'shortDescription', 'longDescription', 'developerName', 'category', 'capabilities']) {
    assert.ok(codex.interface[key], `codex interface missing required ${key}`);
  }
  assert.ok(codex.skills.startsWith('./'), 'codex component paths must start with ./');
  for (const url of [codex.homepage, codex.repository]) assert.match(url, /^https:\/\//u, 'URLs must be absolute https');
});

// ------------------------------------------------------------- evidence tooling

test('page evidence extracts healthy signals and problematic findings', async () => {
  const healthy = extractPageSignals(await load(fixture('html', 'healthy-page.html')), { kind: 'file' });
  const problematic = extractPageSignals(await load(fixture('html', 'problematic-page.html')), { kind: 'file' });
  assert.equal(healthy.signals.title.count, 1);
  assert.equal(healthy.signals.jsonLd.count, 1);
  assert.equal(healthy.signals.hreflang.length, 2);
  assert.ok(problematic.findings.some((finding) => finding.id === 'missing-description'));
  assert.ok(problematic.findings.some((finding) => finding.id === 'multiple-h1'));
  assert.ok(problematic.findings.some((finding) => finding.id === 'jsonld-parse-warning'));
});

test('crawl normalization preserves measured rows', async () => {
  const normalized = normalizeCrawl(await load(fixture('crawl', 'crawl-sample.csv')));
  assert.equal(normalized.rows.length, 4);
  assert.equal(normalized.stats.non2xx, 1);
  assert.equal(normalized.rows[0].url, 'https://example.com/');
});

test('redirect map and migration comparison are deterministic', async () => {
  const mapping = await load(fixture('migration', 'mapping.csv'));
  const comparison = compareMigration(await load(fixture('migration', 'before.csv')), await load(fixture('migration', 'after.csv')), mapping);
  assert.equal(validateRedirectMap(mapping).valid, true);
  assert.ok(comparison.changes.some((change) => change.id === 'url-disappeared'));
  assert.ok(comparison.changes.some((change) => change.id === 'migration-mapping-status-mismatch'));
  assert.equal(comparison.redirectMap.valid, true);
});

test('sitemap diff, JSON-LD checks and link graph produce structured evidence', async () => {
  const diff = diffSitemaps('<urlset><url><loc>https://example.com/a</loc></url></urlset>', '<urlset><url><loc>https://example.com/b</loc></url></urlset>');
  assert.deepEqual(diff.added, ['https://example.com/b']);
  assert.deepEqual(diff.removed, ['https://example.com/a']);
  assert.equal(checkJsonLd(await load(fixture('schema', 'valid.jsonld'))).findings.length, 0);
  assert.ok(checkJsonLd(await load(fixture('schema', 'problematic.jsonld'))).findings.length > 0);
  const graph = buildLinkGraph('source,target\nhttps://example.com/a,https://example.com/b\nhttps://example.com/a,https://example.com/c\n');
  assert.equal(graph.edges.length, 2);
  assert.ok(graph.nodes.some((node) => node.url.endsWith('/b')));
});

test('robots parser keeps consecutive user-agent declarations in one group', () => {
  const parsed = parseRobots('User-agent: *\nUser-agent: ExampleBot\nDisallow: /private\n\nSitemap: https://example.com/sitemap.xml\n');
  assert.equal(parsed.groups[0].agents.length, 2);
  assert.deepEqual(parsed.selected[0].disallow, ['/private']);
  assert.deepEqual(parsed.sitemaps, ['https://example.com/sitemap.xml']);
});

test('network evidence rejects unsupported and private targets', () => {
  assert.throws(() => validateTargetUrl('file:///etc/passwd'), /Only http/iu);
  assert.throws(() => validateTargetUrl('http://127.0.0.1/'), /private/iu);
  assert.throws(() => validateTargetUrl('http://user:pass@example.com/'), /credentials/iu);
});
