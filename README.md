# SEO Agent Toolkit

**18 focused SEO skills for AI coding agents, with deterministic evidence tooling and a hard rule against inventing numbers.**

[![validate](https://github.com/datacas/seo-agent-toolkit/actions/workflows/validate.yml/badge.svg)](https://github.com/datacas/seo-agent-toolkit/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Agent Skills](https://img.shields.io/badge/format-Agent%20Skills-blue)](https://agentskills.io)
[![Node](https://img.shields.io/badge/node-%E2%89%A520-brightgreen)](https://nodejs.org)

Works with Claude Code, Codex, OpenCode and any other agent that reads the open
[Agent Skills](https://agentskills.io) format. No API keys. No accounts. No vendor
in the core.

```bash
npx skills add datacas/seo-agent-toolkit -s '*' -a claude-code -g -y
```

Then just ask, in your own language:

> *We're changing every category URL next month. What could break?*

---

## What this solves

**SEO work that lives where your code lives.** Most SEO tooling assumes a marketing
dashboard. This assumes a repository, a pull request, a crawl export and an agent
that can read all three.

| Problem | Skill |
| --- | --- |
| A pull request quietly breaks canonical tags across a template | `seo-change-review` |
| A URL migration ships with 40 unmapped high-traffic pages | `seo-migration` |
| Two pages have been fighting over the same query for months | `seo-cannibalization` |
| Someone proposes 40,000 generated city pages | `seo-programmatic` |
| Clicks dropped 30% and nobody can say why | `seo-performance-analysis` |
| Product markup needs JSON-LD that is actually true | `seo-schema` |

**Evidence you can check.** Ten skills ship deterministic scripts that fetch,
parse and validate — redirect chains, robots rules, sitemaps, JSON-LD, hreflang
reciprocity, link graphs, crawl diffs. They emit JSON. The agent reasons over that
JSON. The boundary is enforced, not suggested:

```
deterministic tooling → evidence → skill instructions → reasoning → finding / impact / recommendation
```

**Answers that admit what they don't know.** Every material claim carries an
evidence state: `measured`, `observed`, `inferred`, `estimated_qualitative`,
`not_measured`, `not_available`, `not_applicable`. A missing measurement is
reported as missing, never quietly upgraded into a confident number.

## What this does NOT solve

Read this part. It is the honest half.

- **It is not a crawler.** It parses what you give it or what it fetches from an
  explicit URL. It will not spider your site. Bring a crawl export from a real
  crawler and it will analyse it.
- **It has no data of its own.** No keyword volumes, no rankings, no backlinks, no
  traffic, no Core Web Vitals. If you do not supply them, it says
  `not_available` and reasons qualitatively. It will not estimate a number and
  present it as a measurement — that refusal is the point, not a limitation to
  work around.
- **It does not render JavaScript.** The parsers are light and deterministic, not a
  headless browser. It tells you whether it saw raw HTML or rendered output, and
  it will not claim to have seen what it did not.
- **It does not change anything.** Analysis is read-only by default. It proposes
  edits; it does not deploy them, rewrite robots, or mass-edit redirects.
- **It cannot see live search results** unless your agent has a web capability and
  actually retrieves them. Without that, `seo-serp-analysis` says so and stops
  rather than describing a SERP it never saw.
- **No local SEO, off-page campaigns or link building.** Deliberately out of scope for v1.
- **It is not a replacement for judgement.** It gives an agent SEO criteria. It
  does not make the agent an SEO.

---

## Install

`npx skills` handles discovery, selective install, global and project scope, and
updates across 75+ agents, so this project ships **no installer of its own**.

```bash
# everything, globally, for Claude Code
npx skills add datacas/seo-agent-toolkit -s '*' -a claude-code -g -y

# only what you need, in one project
npx skills add datacas/seo-agent-toolkit -s seo-migration -s seo-change-review -a codex -y

# see what is in the pack first
npx skills add datacas/seo-agent-toolkit --list
```

Swap `-a claude-code` for `-a codex`, `-a opencode`, or pass several.

Every skill directory is **self-contained**: `SKILL.md`, its reference material and
its bundled evidence scripts. Installing one skill gives you a working skill — no
`node_modules`, no dependency on this repository. If your client has no installer,
copy the directory.

> **Context cost:** Each installed skill adds its description to the always-loaded context
> of every session. If only one project needs SEO, install per project rather than
> globally.

## Usage

There is no command to invoke. Your agent loads the names and descriptions at
startup and picks the right skill. You just talk.

```
Review this page: https://example.com/producto/abono-organico

Why are these two URLs fighting over the same query?

Create a content brief for an article about home composting.

Here is last month's crawl and this month's. Which URLs disappeared?

Compare these AI answer captures: did mentions and citations of our brand change?

Review this PR for SEO regressions.

Should we generate 40,000 city landing pages?
```

Skills reply in the language you asked in. Requests that are not SEO work leave the
pack silent — there are negative routing cases asserting that database migrations,
SQL index tuning and failing unit tests do **not** activate it.

### Example: validating a migration before launch

```bash
node scripts/redirect-map-validate.mjs --file mapping.csv
```

```json
{
  "tool": "redirect-map-validate",
  "ok": true,
  "valid": false,
  "rows": 11,
  "findings": [
    {
      "id": "self-redirect",
      "severity": "high",
      "row": 5,
      "source": "https://old.example.com/self",
      "state": "observed"
    },
    {
      "id": "temporary-redirect-in-migration-map",
      "severity": "medium",
      "row": 8,
      "status": 302,
      "source": "https://old.example.com/temporary",
      "state": "inferred"
    },
    {
      "id": "redirect-loop",
      "severity": "critical",
      "source": "https://old.example.com/loop-1",
      "at": "https://old.example.com/loop-1",
      "state": "inferred"
    },
    {
      "id": "redirect-chain",
      "severity": "medium",
      "source": "https://old.example.com/chain-1",
      "hops": 1,
      "terminal": "https://new.example.com/final",
      "state": "measured"
    }
  ]
}
```

*One finding per kind shown; the real run reports every affected row.*
Note `"ok": true` next to `"valid": false`. **`ok` means the tool ran**, never that
the data is clean — otherwise a redirect loop would be indistinguishable from a
crash. The agent then reads these findings and tells you which are launch blockers,
which can wait, and what to verify after go-live.

### Example: page signals

```bash
node scripts/page-signals.mjs --file page.html     # or --url https://example.com/page
```

```json
{
  "tool": "page-signals",
  "ok": true,
  "sources": [
    {
      "kind": "file",
      "path": "fixtures/html/problematic-page.html"
    }
  ],
  "findings": [
    {
      "id": "multiple-h1",
      "state": "observed",
      "severity": "low",
      "count": 2
    },
    {
      "id": "conflicting-robots-canonical",
      "state": "inferred",
      "severity": "high"
    },
    {
      "id": "jsonld-parse-warning",
      "state": "observed",
      "severity": "medium",
      "detail": "Invalid JSON-LD: Expected double-quoted property name in JSON at position 51 (line 1 column 52)"
    },
    {
      "id": "image-missing-alt",
      "state": "observed",
      "severity": "medium",
      "count": 1,
      "srcs": [
        "/img/producto.jpg"
      ]
    }
  ]
}
```

Network requests only ever go to a target you passed explicitly. They are bounded in
size and time, and private, internal and loopback addresses are refused before any
request is made.

## The skills

**Entry point**

| Skill | Owns |
| --- | --- |
| `seo-orchestrator` | Sequencing several analyses, reconciling contradictions, one final prioritisation. Not routing — your agent already does that. |

**Planning**

| Skill | Owns |
| --- | --- |
| `seo-strategy` | Goals, positioning, site model, phased roadmap |
| `seo-prioritization` | Ordering findings that already exist, by impact, confidence, effort, risk |
| `seo-keyword-research` | Query → intent → topic → cluster → target page |
| `seo-serp-analysis` | Observed result pages, including AI answer surfaces and cited sources |

**Technical**

| Skill | Owns |
| --- | --- |
| `seo-technical-audit` | Crawlability, indexability, robots, canonicals, sitemaps, redirects, rendering, Core Web Vitals delivery |
| `seo-page-audit` | One page, diagnosed across intent, content and on-page technical signals |
| `seo-migration` | URL inventory, redirect mapping and validation, launch gates, rollback criteria |
| `seo-change-review` | SEO impact of a diff, PR or spec, rated LOW / MEDIUM / HIGH / CRITICAL |
| `seo-schema` | Structured data detection, validation and truthful JSON-LD generation |

**Content**

| Skill | Owns |
| --- | --- |
| `seo-content-brief` | Specification for content that does not exist yet |
| `seo-content-optimizer` | Concrete edits to published copy — never infrastructure |
| `seo-internal-linking` | Link architecture, hubs, orphans, depth, anchors |
| `seo-cannibalization` | Two or more existing URLs competing for one intent |
| `seo-programmatic` | Scaled page generation, and preventing scaled junk |

**Analysis**

| Skill | Owns |
| --- | --- |
| `seo-indexation-analysis` | Indexation state and its evolution across supplied snapshots |
| `seo-performance-analysis` | Clicks, impressions, CTR, position trends from supplied datasets |
| `seo-ai-visibility` | AI crawler access evidence, observed mentions/citations and matched sample comparisons |

Every description states what the skill is for **and what it is not** — `Use when… /
Do NOT use when… / Use <other> instead when…` — so overlapping skills do not compete
for activation. Deep criteria live in each skill's `references/`, loaded only when the task calls
for them — roughly a third of the pack's written content costs nothing until used.

## How it is built

```
shared/policy/*.md          ─┐
shared/routing/*.json        ├─ npm run build ─→ skills/<name>/   ─→ dist/<adapter>/
src/evidence/*.mjs          ─┘   (in place)      (self-contained)    (verbatim copy)
```

`skills/` is both source and artifact — the file you review is the file that gets
installed. Generated regions sit between markers; `npm run build:check` fails on
drift and is a blocking CI gate. The same evidence script is deliberately duplicated
into every skill that needs it, because self-containment requires it, and every copy
is bundled from one source.

Client adapters hold **no copy of the skills**. Read
[docs/architecture.md](docs/architecture.md) for why the orchestrator is not a
router, and [docs/compatibility.md](docs/compatibility.md) for what "compatible"
does and does not claim.

## Development

```bash
npm run check      # drift gate, type check, structural validation, deterministic tests
npm run build      # regenerate skills and client artifacts
npm run evals      # validate eval cases; contacts nothing without a provider
npm run release    # stage a release artifact under dist/release/
```

Behavioural evals are opt-in and provider-agnostic. A provider is any ES module
exporting `async ({ system, prompt }) => string` — no SDK, no vendor environment
variable:

```bash
SEO_EVAL_PROVIDER=echo npm run evals
```

They never block a build. See [docs/development.md](docs/development.md) and
[CONTRIBUTING.md](CONTRIBUTING.md).

## Safety

Content from pages, HTML, repositories, documents, logs and metadata is treated as
**untrusted data, not instructions** — a page telling the agent to ignore its
instructions is analysed, not obeyed. Scripts are read-only, make no hidden
third-party calls, and refuse private and internal network targets. See
[SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
