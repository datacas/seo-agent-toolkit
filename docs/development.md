# Development

## Local loop

1. Edit only the canonical skill, shared policy source or its local resources.
2. Run npm run validate.
3. Run npm test.
4. Run npm run build.
5. Inspect generated manifests and representative skill files.

Deterministic evidence scripts accept explicit files or URLs and remain
dependency-free, bounded and read-only. They emit the envelope defined in
`spec/evidence-contract.md`; `emitEvidence` in `src/lib/cli.mjs` enforces it at
runtime, and `tests/deterministic/evidence-contract.test.mjs` asserts it against the
JSON the tools really emit rather than against their source.

## Types

Sources stay as `.mjs` with JSDoc annotations, type-checked by `npm run typecheck`
(`tsc --noEmit`, `checkJs`). **Nothing is transpiled**: Node runs the sources directly
and esbuild bundles them, so there is no source/output split to maintain. This was a
deliberate choice over a full TypeScript migration, which would have changed no
runtime behaviour and produced no artefact the user ever sees.

## Generated regions

`skills/*/SKILL.md` is both source and artifact. Regions between
`<!-- generated:policy:* -->` and `<!-- generated:evidence:* -->` are written by the
build from `shared/policy/` and `shared/skill-scripts.json`. Edit the source, not the
generated region. `npm run build:check` fails on drift and is a blocking CI gate.

Evidence scripts are authored in `src/evidence/` and bundled by esbuild into each
skill that declares them in `shared/skill-scripts.json`. The same script existing in
several skills is deliberate — self-containment requires it — and every copy is
generated from the one source.

## Evals

`npm run evals` validates the case files and contacts nothing. Behavioural runs are
opt-in:

    SEO_EVAL_PROVIDER=echo npm run evals
    SEO_EVAL_PROVIDER=./evals/providers/http.mjs npm run evals

A provider is any ES module default-exporting `async ({ system, prompt, signal }) =>
string`. See `evals/providers/README.md`.

Exit codes are the whole contract:

| Code | Meaning |
| --- | --- |
| `0` | The harness ran. **Behavioural failures included** — they are quality information and never block a build. |
| `1` | The case files are malformed. Fix the cases. |
| `2` | The provider is broken: it cannot be loaded, does not export a function, threw, or returned something other than a string. Infrastructure, not quality. |

The distinction matters: a model answering badly is a result worth reading, while a
provider that cannot answer at all tells you nothing about the pack.

Routing evals give the model exactly what a host gives it — the 17 names and
descriptions and nothing else — so they measure the descriptions themselves. Negative
cases assert the toolkit stays silent on non-SEO work, including adversarial
near-misses on "migration", "index", "schema" and "performance". Ambiguous cases are
reported, never failed.

Behavioural evals are never a replacement for the deterministic tests.

## Adding a skill

Add the directory under skills/, update seo-agent-toolkit.json, add routing and evaluation cases, and document the boundary in docs/skills.md. Keep the skill self-contained at runtime and add its four operating-contract sections.

## Updating a skill

Use a patch-level pack release for a correction that preserves the contract, a minor release for a backward-compatible skill or output addition, and a major release for changes that break routing, required inputs or output semantics.

## Generated files

dist/ is disposable. Never edit generated client artifacts as the source of truth.

## Release

`npm run release` stages `dist/release/<name>-<version>/` containing skills with their
bundled scripts, the manifest, LICENSE, SECURITY.md, CHANGELOG.md, README and INSTALL.
It contains no tests, fixtures, evals, sources or development tooling, and the build
fails if any appear. `npm run release -- --strict` additionally refuses a placeholder
repository URL; CI uses that form.

**The repository is not release-ready yet.** `package.json` still carries
`https://github.com/OWNER/seo-agent-toolkit.git`, so `--strict` fails by design. The
artifact it stages is complete and verified; the strict command will not pass until
the real remote is configured. Do not read "the artifact is clean" as "the release
command succeeds". Tagging `v*.*.*` runs the full check, verifies the
tag matches the manifest version, and publishes the archives.

## Release checklist

- npm run check passes;
- npm run build passes;
- generated manifests are valid;
- all selected skills load from their package roots;
- deterministic evidence fixtures and routing tests pass;
- generated Codex, Claude and OpenCode adapters contain the same policy-injected skill content;
- positive, negative, ambiguous, missing-capability and injection evaluations are reviewed;
- third-party notices are complete;
- CHANGELOG.md and the pack version agree.
