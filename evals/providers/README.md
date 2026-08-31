# Eval providers

A provider is any ES module that default-exports one function:

```js
export default async function complete({ system, prompt, signal }) {
  return '...model response text...';
}
```

That is the entire contract, and it is enforced: a module that cannot be loaded, does
not default-export a function, throws, or returns anything other than a string is
reported as a provider failure with exit code 2 — never scored as a behavioural
result. The harness never imports a vendor SDK, never reads a vendor-specific
environment variable, and does not care which model answers.

Select one with `SEO_EVAL_PROVIDER`, as a path or a name in this directory:

```bash
SEO_EVAL_PROVIDER=./evals/providers/http.mjs npm run evals
SEO_EVAL_PROVIDER=echo npm run evals
```

Without it the harness validates the cases and exits without contacting anything.

## Bundled providers

- **`echo.mjs`** — deterministic, offline. Exercises the harness itself and is what
  CI smoke-tests. It answers nothing useful and is expected to fail the behavioural
  assertions; that is the point.
- **`http.mjs`** — a generic JSON-over-HTTP provider configured entirely by
  environment variables, so it works against any chat-shaped endpoint without this
  repository naming one.

## Writing your own

Copy `echo.mjs`. Anything that returns a string works: a hosted API, a local model,
a CLI subprocess, or a recorded transcript for regression comparison.
