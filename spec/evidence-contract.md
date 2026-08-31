# Evidence contract

The contract is a portable reporting convention. It does not require JSON and does not replace a client-specific output format.

## Finding fields

Every material finding should expose these fields, as prose, a table or structured data:

- Scope: URL, page set, query set, repository, change set or other boundary.
- Source: user input, file, crawl, rendered page, search observation, dataset or other origin.
- Observed at: timestamp or stated observation window when freshness matters.
- Observation: what was directly seen.
- Finding: the problem or opportunity derived from the observation.
- Impact: why it matters, without promising a ranking or traffic outcome.
- Recommendation: the smallest useful next action.
- Priority: Critical, High, Medium or Low.
- Confidence: High, Medium or Low, reflecting uncertainty in the finding.
- Limitations: missing capabilities, sample bias, stale data or assumptions.
- Validation: how to confirm the action worked.

## Evidence states

Every material assertion must carry one of these states. The state describes the evidence, not the confidence:

- `measured`: a numeric or categorical value produced by a named, scoped measurement;
- `observed`: a signal directly present in supplied material, without implying a measurement;
- `inferred`: a reasoned interpretation derived from measured or observed evidence;
- `estimated_qualitative`: a directional planning judgment without a defensible numeric estimate;
- `not_measured`: the required measurement was not supplied or performed;
- `not_available`: the source or capability needed for the check was unavailable;
- `not_applicable`: the check does not apply to this scope.

Do not use `inferred` to disguise an absent measurement. Do not turn `estimated_qualitative` into a numeric score unless the rubric and assumptions are shown.

## Measurement rules

Metrics are only measurements when the source and scope are known. If a value is estimated for planning, call it an estimate, explain the method and never present it as a search or analytics measurement.

For current search observations, record the query, search market, language, device, timestamp and any personalization caveat when available.

For historical claims, record the comparison windows and baseline. A single snapshot cannot prove growth, decay or a change over time.

---

# Tool output contract

The section above governs how a **skill reports**. This section governs what the
**deterministic tools emit**, so a skill can rely on one shape from all of them.

## Envelope

Every tool prints exactly one JSON object:

```json
{
  "tool": "page-signals",
  "ok": true,
  "sources": [{ "kind": "file", "path": "/abs/path" }],
  "findings": [],
  "signals": {}
}
```

- **`tool`** — the entrypoint that produced this, so output can be attributed.
- **`ok`** — **the tool completed**. It is *not* a judgement on the data. A redirect
  map full of loops still returns `ok: true` with findings. Conflating the two makes
  a data problem indistinguishable from a crash, and it hides real failures.
- **`sources`** — always an array, even for a single input, and always recording what
  was actually read.
- **`findings`** — always present, possibly empty.
- Anything else is tool-specific data.

Exit codes follow the same rule: **zero when the tool ran**, non-zero only on failure.
Data defects are findings, not exit codes.

## Failure

A failure keeps the same shape, so a consumer never branches on structure:

```json
{ "tool": "page-signals", "ok": false, "sources": [], "findings": [], "error": "..." }
```

## Finding

```json
{ "id": "redirect-loop", "state": "inferred", "severity": "critical", "source": "..." }
```

- **`id`** — stable, kebab-case, comparable across runs.
- **`state`** — one of the seven evidence states above. A tool that reports a state it
  cannot justify is worse than one that reports nothing.
- **`severity`** — `critical`, `high`, `medium`, `low` or `info`.
- Any further keys carry the detail that makes the finding actionable.

Enforcement is at runtime, in `emitEvidence`: a finding without an `id`, with an
unknown `state`, or with an unknown `severity` raises an error rather than shipping a
malformed envelope. `tests/deterministic/evidence-contract.test.mjs` asserts the
contract against the JSON the tools actually emit, across every entrypoint.
