# Architecture

SEO Agent Toolkit is a portable skill pack, not a universal agent runtime.

## The installation boundary decides the architecture

An Agent Skills installer copies **one skill directory**. Nothing outside that
directory travels with it. Everything else here follows from that single fact:

- a skill that references a script must physically ship that script inside itself;
- a skill that relies on shared policy must have that policy already inlined;
- `shared/` is a **build-time** source only. No skill reads it at runtime.

This was verified empirically, not assumed: installing a single skill with an
ecosystem installer copies `SKILL.md` and the sibling files in that directory,
and nothing else.

## Source of truth

`skills/` is both the source and the distributed artifact. Generated regions are
delimited by markers and rewritten in place by `npm run build`:

```text
shared/policy/*.md          ─┐
shared/routing/*.json        ├─ npm run build ─→ skills/<name>/   ─→ dist/<adapter>/
src/evidence/*.mjs          ─┘   (in place)      (self-contained)    (verbatim copy)
```

`npm run build:check` regenerates into memory and fails on any drift. CI runs it
as a blocking gate, so a stale bundle or an un-injected policy cannot merge.

### Why generation happens in place, not into a separate output tree

An earlier design injected shared policy only into `dist/`. Because `dist/` is
build output and installers read `skills/`, every installed skill shipped with no
policy at all — no evidence rules, no metric integrity, no language rule, no
security rule. Generating in place removes the possibility: the file that is
reviewed, committed and installed is the same file.

The cost is that `skills/*/SKILL.md` contains generated regions. That is
acceptable because the markers make the boundary explicit and `build:check`
enforces it. The alternative — a parallel `src/skills/` markdown tree — doubles
every skill file, makes editing indirect, and moves the canonical skills off the
path installers look in.

### Why the same script is duplicated across skills

`http-trace.mjs` physically exists inside `seo-technical-audit`,
`seo-page-audit` and `seo-migration`. This is deliberate, not an oversight:
self-containment requires it. Each copy is bundled from one source in
`src/evidence/`, so there is a single place to fix a bug, and `build:check`
proves every copy is current. The test suite asserts that bundles contain no
non-builtin imports.

## Layers

1. **Skills** — portable instructions plus the local resources they need.
2. **Pack manifest** — `seo-agent-toolkit.json`, the canonical skill inventory.
3. **Evidence tooling** — deterministic, read-only Node.js 20+ scripts emitting JSON.
4. **Build and validation** — in-place generation, portability and structure gates.
5. **Adapters** — client manifests and paths. They never fork SEO instructions.
6. **Tests and evals** — blocking structural tests; opt-in behavioural evals.

## Evidence boundary

```text
deterministic tooling → evidence → skill instructions → reasoning → finding / impact / recommendation
```

Scripts collect and validate facts. They never interpret, score or recommend.
The skill reasons over their JSON. When Node.js is unavailable the skill says so,
marks the affected signals `not_measured`, and continues with what it has.

## Orchestration

`seo-orchestrator` is **not** a router in the dispatch sense, and this is
counter-intuitive enough to state plainly so it is not "fixed" later:

A conformant host already loads the `name` and `description` of every installed
skill at startup and selects among them itself. The orchestrator therefore adds
nothing by re-deciding which single skill applies. Its value is the work the host
does not do: **sequencing** several analyses, **synthesising** across domains,
**resolving contradictions** between specialist outputs, and producing one
**final prioritisation**. Its description is deliberately narrow so it does not
compete for activation with the specialists.

The Agent Skills format defines no cross-skill invocation API. The orchestrator
names skills by identifier, never by path, and degrades to a stated plan when the
host cannot load another skill.

## Routing data

`shared/routing/routing-matrix.json` is the single source. It generates the
orchestrator's `references/routing.md` and `spec/routing.md`, and the
deterministic tests assert against it. Two hand-maintained copies of the same
matrix had already drifted before this was introduced, which is why the matrix is
data rather than prose.

## Boundary decisions worth recording

- **`seo-performance-analysis` vs `seo-technical-audit`.** "Performance" is
  ambiguous in SEO. Search-outcome trends (clicks, impressions, CTR, position)
  belong to `seo-performance-analysis`; delivery performance and Core Web Vitals
  belong to `seo-technical-audit`. Both descriptions state the exclusion, and the
  routing boundaries record it.
- **`seo-page-audit` vs `seo-content-optimizer`.** Page diagnosis versus editorial
  edit. The optimizer explicitly disclaims robots, HTTP, redirects, canonical,
  sitemap, rendering and indexation.
- **`allowed-tools` is not used in the core.** The field is experimental and its
  values are client-specific tool names, which would break provider neutrality.
  `compatibility` carries environment requirements instead.

## Scope exception: no first-party installer

The original brief asked for a generic installer (§18) and listed it in acceptance
criteria 8 to 10. This pack **does not ship one**, and that is a deliberate exception
rather than an omission.

The requirement behind §18 is that a user can install everything, one skill, or a
chosen subset, to an explicit destination, without a client-specific assumption.
`npx skills add` was verified to cover all of it: `owner/repo`, full URLs, a URL to a
single skill and local paths; `-s <name>` for a subset, `-s '*'` for everything, `-g`
for global and project scope by default; Claude Code, Codex and OpenCode among many
others; and `update`. Writing a second installer would add a dependency, a
maintenance surface and a competing convention while delivering nothing the
ecosystem tool does not already do.

The obligations the brief attached to the installer are met by other means and are
verified:

- **Install everything, or one skill** — exercised end to end against the ecosystem
  installer; a single-skill install carries its own bundled scripts and policy.
- **No assumed path** — the installer resolves per-client paths; `docs/compatibility.md`
  records them, and the manual fallback is copying a skill directory.
- **A release artifact that installs without cloning** — `npm run release` produces
  it, with the manifest, skills and install documentation and nothing else.

If a capability appears that the ecosystem installer cannot serve, this exception
should be reopened rather than worked around.

## Pre-publication checklist

`npm run release -- --strict` deliberately fails while `package.json` carries the
placeholder repository URL. Replace `OWNER`, then tag `v<version>` matching the
manifest.

## Data flow

```text
request → scope and capabilities → selected skill → observed evidence
        → findings and recommendations → validation plan
```

No API, crawler, analytics provider, search provider or model is mandatory for
the base pack.

## Design pillars

Provider and model portability; deterministic evidence; provenance and integrity;
explicit operating-mode contracts; no fabricated metrics; context efficiency;
SEO-aware change review; safe migration; clean degradation.

Crawler product names in the dated AI visibility access reference describe audit
subjects, not agent runtime dependencies. Only that reference permits operator names;
client-specific tool names and configuration paths remain prohibited throughout the core.
