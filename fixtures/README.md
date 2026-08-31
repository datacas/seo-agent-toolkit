# Deterministic fixtures

Fixtures are intentionally small and synthetic. They are safe local inputs for deterministic evidence scripts and routing tests; they are not production benchmarks.

- `html/healthy-page.html`: coherent title, description, canonical, robots, headings, JSON-LD, hreflang and internal links.
- `html/problematic-page.html`: missing/duplicated signals, conflicting canonical and robots, malformed JSON-LD and weak links.
- `html/conflicting-signals.html`: deliberately conflicting visible, canonical, hreflang and structured-data signals.
- `crawl/crawl-sample.csv`: representative crawl rows with status and metadata problems.
- `migration/before.csv`, `mapping.csv`, `after.csv`: a small migration comparison and redirect-map sample.
- `schema/valid.jsonld`, `schema/problematic.jsonld`: truthful and problematic JSON-LD payloads.
- `git/seo-regression.diff`: synthetic change touching SEO-sensitive code.

Expected findings are documented in `fixtures/expected-findings.json`. Scripts may report additional low-level observations, but must not invent facts beyond the fixture.
