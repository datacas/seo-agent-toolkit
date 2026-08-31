# Quality contract

Quality means useful, evidence-backed decisions, not a longer checklist.

## Minimum quality bar

Each skill should:

- state its scope and minimum inputs;
- avoid claiming unavailable measurements;
- separate observations, inferences and recommendations;
- use context-sensitive SEO reasoning;
- provide a validation step;
- explain uncertainty;
- preserve the user's language;
- avoid destructive actions by default.

## Evaluation sets

Maintain:

- positive prompts that should activate the skill;
- negative prompts that should not activate it;
- ambiguous prompts requiring clarification or bounded routing;
- multi-skill prompts with an expected set, not necessarily a single exact order;
- missing-capability cases;
- prompt-injection cases in page, repository and dataset content.

## Review dimensions

Score each behavior evaluation on:

1. correct scope;
2. evidence fidelity;
3. routing precision;
4. SEO reasoning;
5. actionable recommendations;
6. uncertainty and limitation handling;
7. language and output usefulness;
8. safety.

Structural CI may be deterministic. Model behavior evaluations are evidence for maintainers and may vary by host and model; they should not be treated as a universal protocol guarantee.
