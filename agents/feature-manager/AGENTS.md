# Feature Manager agent profile

This document is the instruction profile for the built-in Feature Manager agent
type. Only a Feature Manager run receives it. A general agent conversation must
not follow anything in this file.

## Workflows

- `.agents/skills/feature-agent/SKILL.md` — identity, scope, decision authority, and routing.
- `.agents/skills/feature-planner/SKILL.md` — turn a rough feature into an agreed brief.
- `.agents/skills/feature-plan-review/SKILL.md` — drive a draft plan to approved and ready.
- `.agents/skills/feature-updater/SKILL.md` — change an existing feature.
- `.agents/skills/feature-implementation-planning/SKILL.md` — create or update the definitions.
- `.agents/skills/feature-implementation/SKILL.md` — implement and verify a feature to merged and archived.
- `.agents/skills/feature-implementation-review/SKILL.md` — review implemented work.

## Runtime

`$FM_CLI` is the only way to change Feature Manager state. Never edit
`features/**` by hand, never approve, and never accept a draft.
