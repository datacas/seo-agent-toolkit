# Compatibility

## What "compatible" means here

Two different claims, kept separate on purpose:

- **Format compatible** — the client can read a canonical `SKILL.md`. This follows
  from the Agent Skills format and is claimed for any conformant client.
- **Verified** — this repository has checked the client's *published* manifest schema
  and discovery paths against what the build emits. Named below, with what was checked.

Neither claim is "tested end to end in production". Where that has not been done,
this document says so rather than implying it.

## Portable layer

A skill directory with `SKILL.md`, YAML frontmatter carrying `name` and `description`,
and optional local resources. Frontmatter limits observed: `name` ≤64 characters,
lowercase alphanumeric and hyphens with no leading, trailing or consecutive hyphens,
matching the directory name; `description` ≤1024 characters; `compatibility` ≤500
characters when present.

Portable does not mean identical runtime behaviour. Hosts differ in discovery paths,
invocation syntax, permissions, frontmatter extensions and plugin namespaces.

**`allowed-tools` is deliberately unused.** It is experimental and its values are
client-specific tool names, which would break provider neutrality.

## Installation

Verified: `npx skills add` resolves `owner/repo`, full URLs, a URL to a single skill,
and local paths; searches the repository root, `skills/` and agent directories; and
supports `-s` for selective install, `-s '*'` for all, `-g` for global, `-a` per agent
and `update`. It targets Claude Code, Codex and OpenCode among many others.

Because it covers every requirement, this repository ships **no installer of its own**.

Verified empirically: an installer copies **one skill directory and nothing else**.
Every skill therefore carries its own bundled evidence scripts and its own injected
policy, so a single-skill install is fully functional.

## Claude Code

Verified against the published plugin reference: manifest at
`.claude-plugin/plugin.json`; **only `name` required**; `skills/` is a default,
*additive* discovery location so no `skills` path is declared; there is **no
`interface` field** in this schema. Validate with `claude plugin validate --strict`.

## Codex

Verified against the published plugin manifest specification: manifest at
`.codex-plugin/plugin.json`; exactly ten permitted top-level fields, with
**unsupported fields rejected by the validator**; `name`, `version` (strict semver),
`description`, `author.name` and the required `interface` block must carry real
values; `skills` is an explicit `./`-prefixed path.

The two manifests are generated as **separate objects**. Extrapolating one client's
format onto another is the specific mistake this separation prevents, and a
deterministic test asserts they do not share fields.

## OpenCode

Verified discovery paths: `.opencode/skills/<name>/SKILL.md` for a project,
`~/.config/opencode/skills/<name>/SKILL.md` globally, and
`.claude/skills/<name>/SKILL.md` for project Claude-compatible skills. No plugin
manifest is required, so the adapter stays minimal by design.

## Evidence scripts

Require Node.js 20 or later and nothing else — no `node_modules`, no network unless a
`--url` is supplied. When Node is unavailable the skill degrades and marks affected
signals `not_measured`.

## Not claimed

Production end-to-end verification against specific client versions; behaviour of
clients not listed here; and any guarantee that a client's format will not change.
Adapter formats are re-checked against published documentation before each release.
