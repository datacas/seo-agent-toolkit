#!/usr/bin/env node
/**
 * Structural gate for the pack. Complements `skills-ref validate`, which only
 * checks frontmatter and naming: this adds portability, self-containment,
 * broken-reference and manifest checks that the reference validator does not.
 */
import { access, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const errors = [];
const readJson = async (...parts) => JSON.parse(await readFile(join(root, ...parts), 'utf8'));
const check = (condition, message) => { if (!condition) errors.push(message); };
const exists = async (path) => { try { await access(join(root, path)); return true; } catch { return false; } };

const manifest = await readJson('seo-agent-toolkit.json');
const scriptMap = await readJson('shared', 'skill-scripts.json');
const routing = await readJson('shared', 'routing', 'routing-matrix.json');

// ------------------------------------------------------------------- manifest
// Validate against the published schema with a real JSON Schema validator, not only
// with the ad-hoc checks below.
const schema = await readJson('spec', 'seo-agent-toolkit.schema.json');
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateManifest = ajv.compile(schema);
if (!validateManifest(manifest)) {
  for (const error of validateManifest.errors ?? []) {
    errors.push(`Manifest schema: ${error.instancePath || '/'} ${error.message}`);
  }
}

check(manifest.name === 'seo-agent-toolkit', 'Manifest name must be seo-agent-toolkit');
check(manifest.format === 'seo-agent-toolkit' && manifest.schemaVersion === 1, 'Manifest format/schemaVersion is invalid');
check(manifest.entrySkill === 'seo-orchestrator', 'Manifest entrySkill must be seo-orchestrator');
check(manifest.skills.length >= 18, 'Pack must contain the baseline skills and AI visibility');
check(new Set(manifest.skills).size === manifest.skills.length, 'Manifest contains duplicate skills');

const onDisk = (await readdir(join(root, 'skills'), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
for (const name of onDisk) check(manifest.skills.includes(name), `skills/${name} exists but is not listed in the manifest`);
for (const name of manifest.skills) check(onDisk.includes(name), `Manifest lists ${name} but skills/${name} does not exist`);

// --------------------------------------------------------- portability rules
// The core must never name a provider, a model or a client-specific tool.
// Adapters and compatibility docs are allowed to; skills never are.
const forbidden = [
  /\bOpenAI\b/i, /\bAnthropic\b/i, /\bClaude\b/i, /\bCodex\b/i, /\bOpenCode\b/i, /\bGPT-?\d/i, /\bGemini\b/i, /\bCursor\b/,  // case-sensitive on purpose: "cursor" is a common identifier
  /\bweb\.run\b/, /\bWebSearch\b/, /\bWebFetch\b/, /\bmcp__/, /\bCLAUDE\.md\b/, /\bAGENTS\.md\b/, /~\/\.claude\b/, /\.codex\b/,
  /\btemperature\s*[=:]/i, /\bmax_tokens\b/, /\ballowed-tools\s*:/
];
for (const name of manifest.skills) {
  const relative = `skills/${name}/SKILL.md`;
  const text = await readFile(join(root, relative), 'utf8');
  for (const pattern of forbidden) {
    const hit = text.match(pattern);
    if (hit) errors.push(`${relative}: provider-specific reference "${hit[0]}" is not allowed in the core`);
  }
  const referenceDir = join(root, 'skills', name, 'references');
  if (await exists(`skills/${name}/references`)) {
    for (const file of await readdir(referenceDir)) {
      const referenceText = await readFile(join(referenceDir, file), 'utf8');
      for (const pattern of forbidden) {
        // This dated profile reference names crawlers as audit subjects, not host APIs.
        // Keep every client-tool/configuration prohibition active even here.
        const subjectReference = name === 'seo-ai-visibility' && file === 'access.md';
        if (subjectReference && [forbidden[0], forbidden[1], forbidden[2]].includes(pattern)) continue;
        const hit = referenceText.match(pattern);
        if (hit) errors.push(`skills/${name}/references/${file}: provider-specific reference "${hit[0]}" is not allowed in the core`);
      }
    }
  }
}

// -------------------------------------------------- frontmatter and structure
for (const name of manifest.skills) {
  const relative = `skills/${name}/SKILL.md`;
  const text = await readFile(join(root, relative), 'utf8');
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---/u);
  if (!frontmatter) { errors.push(`${relative}: missing YAML frontmatter`); continue; }
  const field = (key) => frontmatter[1].match(new RegExp(`^${key}:\\s*(.+)$`, 'mu'))?.[1].trim();
  const nameField = field('name');
  const description = field('description');
  check(nameField === name, `${relative}: frontmatter name must equal the directory name`);
  check(nameField && nameField.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/u.test(nameField), `${relative}: name violates the Agent Skills naming rules`);
  check(description && description.length >= 1 && description.length <= 1024, `${relative}: description missing or over 1024 characters`);
  // An unquoted YAML scalar containing ": " parses as a nested mapping and breaks
  // every spec-compliant loader, so require quoting when the text needs it.
  const quoted = description && /^(".*"|'.*')$/su.test(description);
  check(quoted || !/:\s/u.test(description ?? ''), `${relative}: description contains ": " and must be quoted in YAML`);
  const compatibility = field('compatibility');
  check(!compatibility || compatibility.length <= 500, `${relative}: compatibility exceeds 500 characters`);
  check(text.split('\n').length <= 500, `${relative}: exceeds the 500-line recommendation`);
  for (const heading of ['## Operating contract', '### Inputs', '### Operating modes', '### Capabilities', '### Degradation behavior']) {
    check(text.includes(heading), `${relative}: missing ${heading}`);
  }
  check(text.includes('<!-- generated:policy:start -->'), `${relative}: shared policy is not injected; run npm run build`);
  check(!text.includes('seo-indexation-monitor') && !text.includes('seo-serp-competitor-analysis'), `${relative}: stale skill name`);

  // Broken references: every relative link or scripts/ path must exist inside the skill.
  const targets = new Set([
    ...[...text.matchAll(/\]\((?!https?:)([^)#]+)\)/gu)].map((match) => match[1].trim()),
    ...[...text.matchAll(/node (scripts\/[a-z0-9-]+\.mjs)/gu)].map((match) => match[1])
  ]);
  for (const target of targets) {
    if (!(await exists(`skills/${name}/${target}`))) errors.push(`${relative}: broken reference to ${target}`);
  }
}

// -------------------------------------------------------------- self-containment
for (const [skillName, entries] of Object.entries(scriptMap.skills)) {
  check(manifest.skills.includes(skillName), `shared/skill-scripts.json maps unknown skill ${skillName}`);
  for (const id of entries) {
    const entry = scriptMap.entrypoints[id];
    check(Boolean(entry), `shared/skill-scripts.json: unknown entrypoint ${id}`);
    if (!entry) continue;
    check(await exists(`src/evidence/${id}.mjs`), `Missing evidence source: src/evidence/${id}.mjs`);
    const bundled = `skills/${skillName}/scripts/${entry.file}`;
    if (!(await exists(bundled))) { errors.push(`Missing bundled script: ${bundled}; run npm run build`); continue; }
    const code = await readFile(join(root, bundled), 'utf8');
    for (const [, specifier] of code.matchAll(/^import\s[\s\S]*?from\s+["']([^"']+)["']/gmu)) {
      check(specifier.startsWith('node:'), `${bundled}: non-builtin import "${specifier}" breaks self-containment`);
    }
  }
}

// ----------------------------------------------------------------- routing data
const reachable = new Set(routing.routes.flatMap((route) => [...route.primary, ...route.additions]));
for (const name of manifest.skills) {
  check(reachable.has(name), `${name} is unreachable from shared/routing/routing-matrix.json`);
  check(Boolean(routing.boundaries[name]), `${name} has no boundary statement in the routing matrix`);
}
for (const name of reachable) check(manifest.skills.includes(name), `Routing matrix names unknown skill ${name}`);

// -------------------------------------------------------------- required files
for (const file of [
  'SECURITY.md', 'README.md', 'LICENSE', 'CHANGELOG.md', 'CONTRIBUTING.md',
  'shared/policy/evidence.md', 'shared/policy/security.md', 'shared/routing/routing-matrix.json', 'shared/skill-scripts.json',
  'fixtures/html/healthy-page.html', 'fixtures/html/problematic-page.html', 'fixtures/html/conflicting-signals.html',
  'fixtures/crawl/crawl-sample.csv', 'fixtures/migration/before.csv', 'fixtures/migration/mapping.csv', 'fixtures/migration/after.csv',
  'fixtures/schema/valid.jsonld', 'fixtures/schema/problematic.jsonld', 'fixtures/git/seo-regression.diff', 'fixtures/expected-findings.json'
]) {
  check(await exists(file), `Missing required file: ${file}`);
}

console.log(JSON.stringify({ ok: errors.length === 0, errors, skills: manifest.skills.length, bundledScripts: Object.values(scriptMap.skills).flat().length }, null, 2));
if (errors.length) process.exitCode = 1;
