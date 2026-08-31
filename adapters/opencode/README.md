# OpenCode adapter

OpenCode reads Agent Skills directly. **No plugin manifest is required**, so this
adapter is deliberately minimal — the toolkit's rule is to keep an adapter thin when
the client can install the skills as they are.

Discovery locations:

| Scope | Path |
| --- | --- |
| Project | `.opencode/skills/<name>/SKILL.md` |
| Global | `~/.config/opencode/skills/<name>/SKILL.md` |
| Project, Claude-compatible | `.claude/skills/<name>/SKILL.md` |

Preferred install:

```bash
npx skills add <owner>/seo-agent-toolkit -s '*' -a opencode -y
```

Otherwise copy any directory from `skills/` into one of the paths above. Skill names
must be unique across all locations.

Generated skills are emitted to `dist/opencode/` for convenience; they are identical
to the canonical ones.
