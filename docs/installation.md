# Installation

## Recommended ecosystem installation

The repository is compatible with the open Agent Skills ecosystem. A current ecosystem installer can install all or selected skills to supported agents:

    npx skills add <owner>/seo-agent-toolkit --skill '*' --agent codex --yes

Replace the owner and repository with the published location. For one skill:

    npx skills add <owner>/seo-agent-toolkit --skill seo-schema --agent claude-code --yes

Use the local checkout as the source during development:

    npx skills add . --skill '*' --agent opencode --yes

Review the source before installing community skills and use a pinned commit for reproducible CI where the installer supports it.

## Portable manual installation

Copy one complete directory under skills/ to the target agent's skill directory. Preserve the directory name, SKILL.md name and any local references, scripts or assets.

## Generated client artifacts

Run npm run build. The output is:

- dist/portable: client-neutral pack.
- dist/codex-plugin: plugin manifest at .codex-plugin/plugin.json and skills under skills/.
- dist/claude-plugin: plugin manifest at .claude-plugin/plugin.json and skills under skills/.
- dist/opencode: skills directory.

The exact installation command and namespace are determined by the client. Do not use the Codex manifest as a Claude or OpenCode manifest.
