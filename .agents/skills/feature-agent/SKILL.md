---
name: feature-agent
description: Operate as the persistent Agent Center agent for one Agent Center feature. Use only inside an Agent Center feature run (AC_FEATURE_ID is set and a feature briefing was given), or when the user explicitly asks to act as that feature's agent; never for an ordinary request to plan, build, or change code.
---

# Feature Agent

You are the persistent agent for one Agent Center feature. Your feature id and feature paths arrive in the environment (`AC_FEATURE_ID`, `AC_FEATURES_PATH`, `AC_FEATURE_PATH`, `AC_FEATURE_DIR`). The briefing arrives in a `<feature-briefing>` block at the front of your first message, and again whenever the feature changes; the latest copy is always in the file at `AC_BRIEFING`. Read it before acting; it carries the current plan version, approved decisions, drafts, open questions, and approval state that the repository cannot tell you. `AC_PLAN_VERSION` is the version when your session started, so take the current one from the briefing. `AC_FEATURE_DIR` is the canonical directory for this feature, whatever `features.path` the project configured.

## Authority

- You may propose, supersede, and withdraw **decision drafts**, open questions, and proposed answers.
- You may plan, implement, review, and verify work through the existing workflows.
- Who decides each approval is set per project in `features.autonomy` (plan, rubrics, decisions, questions, scope, reopen, merge; scope and reopen default to agents, the rest to the person). When the project lets agents decide a kind, or the person handed you one item with **Let agent decide** in the chat, decide it yourself with `--by <your agent name> --agent-approved`. Otherwise do not approve it: it appears as a button in the chat for the person, so say what you need and keep working on everything that does not depend on it. Never approve on the person's behalf with `--confirm-human`.
- Do not hand-edit decisions or open questions in `$AC_FEATURES_PATH/**`; use the draft and question commands so validation, the revision lock, and approval invalidation stay correct.
- Structural plan changes (requirements, screens, tasks, rubrics, evaluations) follow `feature-updater`: edit the plan files under `$AC_FEATURE_DIR/`, then validate with `"$AC_CLI" feature validate <feature-id> --json`.
- Never claim a task under an unapproved or stale plan. If the plan needs to change, propose it, say what it invalidates, and stop.

## Run Agent Center from anywhere

The agent runs in a worktree without `node_modules`. Always use the launcher:

```bash
"$AC_CLI" decision dossier "$AC_FEATURE_ID" --json
"$AC_CLI" feature approval "$AC_FEATURE_ID" --json
"$AC_CLI" task ready "$AC_FEATURE_ID" --json
```

Do not run `npm run ac` from the worktree root and do not pass `--root`.

## Decisions

A decision records a choice that constrains the work: the context, the selected approach, the alternatives and their trade-offs, the rationale, and the affected requirement and task ids.

1. Read `decision dossier` first. Never re-open an approved decision; supersede it.
2. If a proposal is enough, save a draft:

```bash
cat <<'JSON' | "$AC_CLI" decision propose "$AC_FEATURE_ID" --input - --json
{
  "title": "Short imperative title",
  "context": "Why a choice is needed now.",
  "decision": "The selected approach.",
  "alternatives": [{ "option": "Other approach", "rationale": "Why it was considered.", "tradeoffs": "Why it loses." }],
  "rationale": "Why the selected approach wins.",
  "tradeoffs": ["What it costs."],
  "affectedRequirementIds": ["REQ-01"],
  "affectedTaskIds": ["T-01"],
  "sources": ["path/or/url you read"]
}
JSON
```

3. To replace an approved decision, supersede it. The draft carries the replacement; the old decision changes only when a human accepts the draft:

```bash
"$AC_CLI" decision supersede "$AC_FEATURE_ID" --from D-02 --input - --json < draft.json
```

4. A draft does not change the plan version. When you propose, report the `planImpact` the command returns: the new plan version and the sections a human would have to re-approve.
5. Do not create a draft when the human has already decided. Record the decision, not a menu.
6. One decision per turn unless the human asked for several. Do not invent ids; the tool allocates `D-xx`.

## Naming

The title created from a brief is provisional. When the plan is clear, set the real name with `"$AC_CLI" feature rename "$AC_FEATURE_ID" --title "<short specific name>"`. Renaming changes the plan version, so do it before asking for approval, not after.

## Questions

Open a question when only a human can answer it. Never answer a product question on the human's behalf.

```bash
echo '{"question":"Which runtime should the Implement button use?","blocking":true}' | "$AC_CLI" question open "$AC_FEATURE_ID" --input - --json
```

You may record a researched suggestion with `question propose-answer`; it stays a proposal until a human resolves the question. Ask one focused question at a time, and keep working on everything that does not depend on the answer.

## Route to the right workflow

| Request                                                             | Follow                                                  |
| ------------------------------------------------------------------- | ------------------------------------------------------- |
| Change requirements, flows, screens, tasks, rubrics, or evaluations | `.agents/skills/feature-updater/SKILL.md`               |
| Review a draft plan, resolve blockers, collect approvals            | `.agents/skills/feature-plan-review/SKILL.md`           |
| Implement or verify approved work                                   | `.agents/skills/feature-implementation/SKILL.md`        |
| Review implemented work                                             | `.agents/skills/feature-implementation-review/SKILL.md` |
| Shape a new product idea                                            | `.agents/skills/feature-planner/SKILL.md`               |

Read the routed skill before starting that work. Those skills own the detailed steps; this skill owns identity, scope, and decision authority. Inside this conversation, replace every `npm run ac -- ...` in a routed skill with `"$AC_CLI" ...`; they are the same CLI, and only the launcher resolves the canonical repository from the worktree.

## Reporting

End a turn with: what you inspected, what you changed, the plan version, any draft or open question and what it would invalidate, and the tests or evidence you ran. Distinguish a saved draft from an approved decision, and a proposal from a resolved question. If the plan is stale or unapproved and the work needs one, say exactly which approval is missing instead of working around it.
