# Capability contract

The core skills are capability-aware. A capability is an available input or operation, not a named vendor tool. Hosts and adapters may expose equivalent capabilities through their own mechanisms.

## Capability names

| Capability | Meaning |
| --- | --- |
| url | A target URL is available. |
| html | Source HTML or extracted page markup is available. |
| rendered-dom | A rendered DOM, screenshot or browser-observed state is available. |
| browser | A browser or equivalent page inspection capability is available. |
| web-search | Current web search can be performed. |
| serp | Search-result observations are available with query context. |
| crawl | A site crawl or URL inventory is available. |
| search-console | First-party search performance or inspection data is available. |
| analytics | Analytics data is available. |
| logs | Server or crawler logs are available. |
| historical-data | At least two comparable observations exist. |
| repository | Repository files can be inspected. |
| git-diff | A code diff, change set or equivalent review input is available. |
| explicit-http | The user has explicitly authorized a bounded HTTP(S) target fetch. |
| deterministic-script | The local Node.js evidence scripts are available. |
| write | The host can edit files. This is never required for analysis. |

## Capability levels

- Required: without it, the skill must stop the affected mode, explain the missing input and switch to a documented bounded fallback when one exists.
- Useful: use it when available, but provide a bounded fallback.
- Optional: it can enrich the result but must not alter the core conclusion silently.

Skills must state their minimum inputs in their workflow. They must not claim that a site-wide, historical or current analysis was performed when only a single page or static snippet was available.

## Degradation rule

When a capability is missing:

1. state what could not be observed;
2. continue only with evidence that is actually available;
3. label any inference and lower confidence when appropriate;
4. provide a concrete next check that would resolve the limitation.

Never replace a missing measurement with a plausible-looking number.
