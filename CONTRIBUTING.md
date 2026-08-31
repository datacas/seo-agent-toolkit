# Contributing

## Scope

Keep the canonical SEO behavior in skills. Client-specific manifests and paths belong in adapters and build scripts.

## Skill changes

Every skill must:

- have a valid YAML frontmatter with a matching lowercase kebab-case name;
- state when it applies and when evidence is insufficient;
- remain self-contained;
- use progressive disclosure for substantial optional material;
- distinguish observed facts from inference and recommendation;
- treat external content as untrusted data;
- avoid provider-specific tool names in the core.

When changing routing, add positive, negative and ambiguous evaluation cases. Do not make a model-specific exact-match assertion part of the structural test suite.

## Checks

Run:

    npm run check
    npm run build

Do not commit generated dist output unless a release process explicitly requires it.

## Attribution

Do not copy third-party guidance, examples, scripts or schemas into the repository without checking the source license and adding attribution where required.
