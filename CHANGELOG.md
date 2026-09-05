# Changelog

## 0.2.0

- Added seo-ai-visibility with dated crawler profiles, explicit evidence boundaries and self-contained access tools.
- Added offline AI answer snapshot validation and matched-context comparison, with separate missing-data denominators and provenance.
- Added AI visibility routing, synthetic fixtures and deterministic/behavioral evaluation cases.


All notable changes to this project will be documented here.

## 0.1.0 - 2026-08-30

- Added the portable 17-skill SEO core, including migration and renamed indexation analysis.
- Added capability, evidence, routing and quality contracts.
- Added read-only Node.js evidence scripts for HTTP, robots, sitemaps, page signals, links, crawl data, metadata, schema and migrations.
- Added shared development policy injection, security policy, synthetic fixtures and optional provider-pluggable model eval cases.
- Added client artifact builders for Codex, Claude Code and OpenCode.
- Added structural validation, deterministic routing/evidence tests and behavior-evaluation fixtures.
- Generated shared policy and bundled evidence scripts directly into the canonical skills, so an individually installed skill carries its policy and its tooling.
- Made `shared/routing/routing-matrix.json` the single source for both routing documents.
- Rewrote all 17 descriptions with an explicit `Use when / Do NOT use / use <skill> instead` boundary, and separated search-outcome analysis from Core Web Vitals delivery analysis.
- Added portability, self-containment, broken-reference and YAML-safety gates to validation, and a blocking `build --check` drift gate.
- Added GitHub Actions CI with an opt-in, non-blocking evals job.
- Replaced topic checklists with decision criteria across all 17 skills, deferring 16 criteria references that load only on demand.
- Unified section names and order across skills, and gave the orchestrator an explicit output contract.
- Added behavioural eval cases with 10 negative prompts including adversarial near-misses, plus a provider-agnostic harness that is opt-in and never blocks a build.
- Added release packaging and a tag-triggered release workflow that verifies the tag matches the manifest version.
- Regenerated the Claude Code and Codex plugin manifests as separate objects matching each client's published schema.
- Defined a tool output contract: a uniform envelope (`tool`, `ok`, `sources`, `findings`) from every evidence script, with `id`, evidence `state` and `severity` required on every finding, enforced at runtime and asserted against real output.
- Decoupled `ok` and exit codes from data quality: a tool that ran reports success even when the data has defects, so a data problem is no longer indistinguishable from a crash.
- Made `link-graph` and `sitemap` emit findings, and added the missing hreflang, sitemap, robots and link-graph fixtures.
- Added JSDoc types with `checkJs` type checking as a blocking gate, with no transpilation step.
- Fixed hreflang reciprocity to be judged per language, so an x-default no longer masks a missing return link.
- Fixed schema-check to accept HTML as its usage promised, and to report malformed JSON-LD as a finding instead of aborting the envelope.
- Fixed sitemap and sitemap-diff CSV handling, which treated a whole CSV row as a URL, and made the diff carry the parser's structural findings.
- Added image extraction and alt findings to page-signals, which its description had promised but never delivered.
- Corrected network flags and usage strings that disagreed with what the tools actually do, and added a test that derives them from the source.
- Decoupled ok from data quality in hreflang-check, recorded sources in http-trace, and made provider failures in the eval harness report cleanly instead of leaking a stack trace.
- Validated the manifest with a real JSON Schema validator, added multi-skill routing eval cases, and fixed the npm test glob that failed on the Node version CI pins.
- Brought eval provider loading inside the provider error contract, so a missing or malformed provider reports as JSON with exit 2 instead of a module-resolution stack trace, and resolved absolute provider paths correctly.
- Implemented the x-default checks hreflang-check advertised but never performed: duplicate declarations per page, cluster disagreement about the default URL, and targets outside the supplied set.
- Made a provider that returns a non-string fail as infrastructure with exit 2 instead of escaping as a TypeError, and documented the harness exit-code contract in full.
- Distinguished an absent x-default from one that is present but invalid, so a page declaring two is no longer reported as declaring none.
- Excluded x-default from the generic hreflang reciprocity loop, so one defect is no longer reported by two checks, and extended the fixture to cover an x-default target outside the supplied set.
