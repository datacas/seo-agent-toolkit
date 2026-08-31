# Model evaluations

Deterministic routing tests and evidence tests are the blocking quality gate. Behavioral model evaluations are optional, provider-pluggable and disabled by default so the repository does not require an account, model or network service.

`cases/` contains stable prompts and expected routing constraints. A future provider adapter may run the same cases against Claude, GPT, OpenCode-compatible models or another provider and compare structured output against the contracts. A provider must not be allowed to change the canonical skill instructions or silently turn missing evidence into measurements.

Run the contract checker with `node evals/run.mjs`. With no provider configured it validates case shape and exits successfully while reporting that behavioral execution is disabled.
