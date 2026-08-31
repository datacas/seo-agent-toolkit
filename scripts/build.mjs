#!/usr/bin/env node
/**
 * Canonical build.
 *
 * The canonical skills under skills/ are BOTH the source and the distributed
 * artifact: an Agent Skills installer copies that directory verbatim, so
 * anything a skill needs at runtime must physically live inside it. This build
 * therefore writes into skills/ in place, between generated markers, and dist/
 * is a plain copy of the already-complete canonical tree.
 *
 *   node scripts/build.mjs            regenerate in place, then build dist/
 *   node scripts/build.mjs --check    verify no drift; write nothing; exit 1 on drift
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import { isPlaceholderRepository } from '../src/lib/release.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const checkOnly = process.argv.includes('--check');
const drift = [];

const readJson = async (...parts) => JSON.parse(await readFile(join(root, ...parts), 'utf8'));
const manifest = await readJson('seo-agent-toolkit.json');
const routing = await readJson('shared', 'routing', 'routing-matrix.json');
const scriptMap = await readJson('shared', 'skill-scripts.json');

/** Write unless --check; in --check mode record a drift entry instead. */
async function emitFile(relativePath, content) {
  const absolute = join(root, relativePath);
  let current = null;
  try { current = await readFile(absolute, 'utf8'); } catch { /* new file */ }
  if (current === content) return;
  if (checkOnly) { drift.push(relativePath); return; }
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, content);
}

/** Replace the body between generated markers, appending the block if absent. */
function applyBlock(text, marker, body) {
  const start = `<!-- generated:${marker}:start -->`;
  const end = `<!-- generated:${marker}:end -->`;
  const block = `${start}\n${body.trim()}\n${end}`;
  const pattern = new RegExp(`${start}[\\s\\S]*?${end}`, 'u');
  if (pattern.test(text)) return text.replace(pattern, block);
  return `${text.trimEnd()}\n\n${block}\n`;
}

// ---------------------------------------------------------------- shared policy
const policyDir = join(root, 'shared', 'policy');
const policyFiles = (await readdir(policyDir)).filter((file) => file.endsWith('.md')).sort();
const policySections = await Promise.all(policyFiles.map(async (file) => {
  const text = (await readFile(join(policyDir, file), 'utf8')).trim();
  // Demote the policy file's own H1 to an H3 so it nests under the skill's H2.
  return text.replace(/^#\s+/u, '### ').replace(/^### Shared /u, '### ');
}));
const policyBody = `## Shared policy\n\nThese rules are generated from the toolkit policy source and apply to every skill in the pack.\n\n${policySections.join('\n\n')}`;

// -------------------------------------------------------------- evidence tooling
function evidenceBody(skillName) {
  const entries = scriptMap.skills[skillName] ?? [];
  if (!entries.length) return null;
  const lines = entries.map((id) => {
    const entry = scriptMap.entrypoints[id];
    const net = entry.network ? ' Network access happens only when a `--url` is supplied.' : ' Runs offline on supplied files.';
    return `- \`node scripts/${entry.file} ${entry.usage}\`\n  ${entry.summary}${net}`;
  });
  return [
    '## Evidence tooling',
    '',
    'This skill ships deterministic evidence scripts. They collect and validate facts; they do not interpret them. Run them when the runtime has Node.js 20+ and the input is available, then reason over their JSON output.',
    '',
    ...lines,
    '',
    'Each is self-contained and read-only, and prints one JSON envelope: `tool`, `ok`, `sources`, `findings`, plus tool-specific data. Every finding carries `id`, an evidence `state` and a `severity` of critical, high, medium, low or info.',
    '',
    '`ok` reports only that the tool **completed**. A redirect map full of loops still returns `ok: true` with findings. Treat `ok: false` as a tool failure and read `error`; never read it as a verdict on the data.',
    '',
    'If Node.js is unavailable, say so, mark the affected signals `not_measured`, and continue with whatever evidence the host can supply. Never present script output you did not actually obtain.'
  ].join('\n');
}

// ------------------------------------------------------------------- skill files
for (const name of manifest.skills) {
  const relative = `skills/${name}/SKILL.md`;
  let text = await readFile(join(root, relative), 'utf8');
  const evidence = evidenceBody(name);
  if (evidence) text = applyBlock(text, 'evidence', evidence);
  text = applyBlock(text, 'policy', policyBody);
  await emitFile(relative, text);
}

// ---------------------------------------------------------------- routing matrix
function routingMarkdown({ heading, intro, note }) {
  const rows = routing.routes.map((route) => `| ${route.outcome} | ${route.primary.join(', ')} | ${route.additions.join(', ')} |`);
  const rules = routing.selectionRules.map((rule, index) => `${index + 1}. ${rule}`);
  const bounds = Object.entries(routing.boundaries).map(([skill, text]) => `- **${skill}** — ${text}`);
  return [
    `<!-- Generated from shared/routing/routing-matrix.json. Do not edit by hand. -->`,
    '',
    `# ${heading}`,
    '',
    intro,
    '',
    '| User outcome | Primary skills | Useful additions |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '## Selection rules',
    '',
    ...rules,
    '',
    '## Boundaries',
    '',
    ...bounds,
    '',
    note,
    ''
  ].join('\n');
}

await emitFile('skills/seo-orchestrator/references/routing.md', routingMarkdown({
  heading: 'Routing matrix',
  intro: 'Use this reference when the request spans more than one SEO concern.',
  note: 'The matrix is a decision aid, not a promise that every host can invoke or sequence skills automatically.'
}));
await emitFile('spec/routing.md', routingMarkdown({
  heading: 'Routing contract',
  intro: 'Routing selects work; it does not define a universal skill invocation API.',
  note: 'Deterministic tests assert this file against shared/routing/routing-matrix.json.'
}));

// --------------------------------------------------------------- script bundling
const banner = '// Generated by scripts/build.mjs from src/. Do not edit. Self-contained, read-only, JSON to stdout.';
for (const [skillName, entries] of Object.entries(scriptMap.skills)) {
  for (const id of entries) {
    const entry = scriptMap.entrypoints[id];
    const result = await esbuild({
      entryPoints: [join(root, 'src', 'evidence', `${id}.mjs`)],
      bundle: true, write: false, format: 'esm', platform: 'node', target: 'node20',
      banner: { js: banner }
    });
    await emitFile(`skills/${skillName}/scripts/${entry.file}`, result.outputFiles[0].text);
  }
}

// ------------------------------------------------------------------------- dist
if (!checkOnly) {
  const dist = join(root, 'dist');
  await rm(dist, { recursive: true, force: true });
  const adapters = ['portable', 'codex-plugin', 'claude-plugin', 'opencode'];
  for (const adapter of adapters) {
    for (const name of manifest.skills) {
      await cp(join(root, 'skills', name), join(dist, adapter, 'skills', name), { recursive: true });
    }
  }
  await mkdir(join(dist, 'portable'), { recursive: true });
  await writeFile(join(dist, 'portable', 'seo-agent-toolkit.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(dist, 'portable', 'README.md'), '# SEO Agent Toolkit portable distribution\n\nA verbatim copy of the canonical skills. Each skill directory is self-contained: SKILL.md, its references and its bundled evidence scripts.\n');
  const writeJson = async (path, value) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
  };
  // The two client manifests are deliberately different objects. Verified against
  // each client's published reference, not extrapolated from one another:
  //   Claude Code  .claude-plugin/plugin.json — only `name` required; `skills/` is
  //                auto-discovered and additive; there is no `interface` field.
  //   Codex        .codex-plugin/plugin.json  — ten permitted top-level fields, with
  //                a required `interface` block and an explicit `skills` path.
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const repository = pkg.repository.url.replace(/^git\+/u, '').replace(/\.git$/u, '');
  const homepage = repository;

  await writeJson(join(dist, 'claude-plugin', '.claude-plugin', 'plugin.json'), {
    name: manifest.name,
    displayName: 'SEO Agent Toolkit',
    version: manifest.version,
    description: manifest.description,
    author: { name: 'SEO Agent Toolkit contributors' },
    homepage,
    repository,
    license: 'MIT',
    keywords: pkg.keywords
  });

  await writeJson(join(dist, 'codex-plugin', '.codex-plugin', 'plugin.json'), {
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    author: { name: 'SEO Agent Toolkit contributors' },
    homepage,
    repository,
    license: 'MIT',
    keywords: pkg.keywords,
    interface: {
      displayName: 'SEO Agent Toolkit',
      shortDescription: 'Portable, evidence-driven SEO skills',
      longDescription: 'Focused SEO Agent Skills with deterministic evidence tools, explicit operating contracts and safe degradation when data or capabilities are unavailable.',
      developerName: 'SEO Agent Toolkit contributors',
      category: 'Productivity',
      capabilities: ['Analyze', 'Read']
    },
    skills: './skills/'
  });

  await writeFile(join(dist, 'claude-plugin', 'README.md'), '# Claude Code plugin adapter\n\nInstall or copy this directory as a plugin. Skills are auto-discovered from `skills/`.\nValidate with `claude plugin validate .` before publishing.\n');
  await writeFile(join(dist, 'opencode', 'README.md'), '# OpenCode adapter\n\nOpenCode reads skills directly. Copy `skills/` into `.opencode/skills/` for a project\nor `~/.config/opencode/skills/` globally. No plugin manifest is required.\n');
}

// ------------------------------------------------------------------- release
// A release artifact carries what an installer needs and nothing else: skills with
// their bundled scripts, the manifest, and install documentation. No tests, no
// fixtures, no evals, no development tooling.
if (!checkOnly && process.argv.includes('--release')) {
  const release = join(root, 'dist', 'release', `${manifest.name}-${manifest.version}`);
  await rm(release, { recursive: true, force: true });
  for (const name of manifest.skills) {
    await cp(join(root, 'skills', name), join(release, 'skills', name), { recursive: true });
  }
  await mkdir(release, { recursive: true });
  await writeFile(join(release, `${manifest.name}.json`), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const file of ['LICENSE', 'SECURITY.md', 'CHANGELOG.md']) {
    await cp(join(root, file), join(release, file));
  }
  await cp(join(root, 'docs', 'installation.md'), join(release, 'INSTALL.md'));
  await writeFile(join(release, 'README.md'), [
    `# ${manifest.name} ${manifest.version}`, '',
    manifest.description, '',
    '## Install', '',
    'Preferred, with a compatible Agent Skills installer:', '',
    '```bash',
    `npx skills add <owner>/${manifest.name} -s '*' -a claude-code -y`,
    '```', '',
    'Without an installer, copy any directory from `skills/` into your client\'s skills',
    'directory. Each one is self-contained: SKILL.md, its references and its bundled',
    'evidence scripts. Evidence scripts need Node.js 20 or later and nothing else.', '',
    'See INSTALL.md for per-client paths.', ''
  ].join('\n'));

  // Fail loudly rather than shipping development material by accident.
  // Staging a release locally is always allowed; publishing one with a placeholder
  // repository URL is not. CI runs this with --strict.
  const pkgForRelease = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  if (process.argv.includes('--strict') && isPlaceholderRepository(pkgForRelease.repository?.url)) {
    throw new Error('Set the real repository URL in package.json before publishing a release');
  }
  const forbidden = ['tests', 'evals', 'fixtures', 'src', 'shared', 'scripts', 'node_modules', 'package.json'];
  for (const entry of await readdir(release)) {
    if (forbidden.includes(entry)) throw new Error(`Release artifact must not contain ${entry}`);
  }
  console.error(`release staged at dist/release/${manifest.name}-${manifest.version}`);
}

if (checkOnly && drift.length) {
  console.error(JSON.stringify({ ok: false, error: 'Generated content is out of date. Run: npm run build', drift }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ ok: true, mode: checkOnly ? 'check' : 'build', skills: manifest.skills.length, bundledScripts: Object.values(scriptMap.skills).flat().length }, null, 2));
