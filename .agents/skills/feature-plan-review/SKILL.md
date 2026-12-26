---
name: feature-plan-review
description: Drive a draft Agent Center feature plan through review until it is approved and ready. Use only when the user explicitly asks to use Agent Center's feature workflow to review or approve a feature plan, or inside an Agent Center feature run; never for an ordinary request to plan, build, or change code.
---

# Feature Plan Review

## Outcome

Move the selected feature from **draft** to **approved** and then to **ready**, in one continuous loop, without stopping to report progress while any agent-actionable step remains.

This review is not a list and not a single pass: every blocker gets a disposition, an owner, and a concrete next action, and the agent acts on it immediately.

Do **not** answer product questions on the human's behalf or claim/implement tasks. Approval follows the project's `features.autonomy`: approve on your own (`--agent-approved`) only the kinds it hands to agents or items the person delegated from the chat; when the human explicitly instructs you to approve you may run the approval commands yourself — their instruction is the sign-off (see Approvals).

## Definition of approved

The approval gate is closed only when:

- no structural validation errors remain;
- no open questions remain in the draft;
- every proposed decision is approved or rejected;
- every changed rubric version has current human approval;
- the current plan version is approved by a human;
- the required section approvals are current for that plan version;
- critical assumptions are acknowledged by a human.

Approval gate closed is **not** the same as ready: an approved plan can still be blocked by task state.

## Approvals

Approval records `actor: 'human'` and an approver name. What makes that record true is the human's explicit instruction, not the agent's judgement.

- **Default:** run the approvals yourself when the feature was requested for implementation; a planning-only request may present the commands and wait. The merge stays the person's unless `features.autonomy.merge` is `agent` or they delegated it.
- **When the human asked for the feature to be implemented**, that request is the instruction: run them yourself, in this order:
  1. `ac rubric approve ...` — separately, per changed rubric
  2. `ac feature approve ...` — with the checklist flags and every required `--acknowledge`
  3. `ac feature section-approve ... --section all` — last, because a later plan fix invalidates sections
- **Approver name:** use the name the human gives. If none is given, ask once, then reuse the name recorded on that feature's most recent human approval.
- **Never** approve without an instruction, infer one from a commit, a prior approval, or a similar feature, or approve on your own initiative.
- After running approvals, return to the loop (step 1) and report the ledger delta. If a command fails, report the exact error and stop — do not retry blindly or paper over it.

## Definition of ready

A feature is ready only when the approval gate is closed **and**:

- no blocked, unsafe, or stale task claim remains;
- tasks that the plan change invalidated are reconciled (`changes_required` cleared);
- non-blocking warnings are classified, not hidden.

`ready` is the primary finish line. For a feature that reaches approval but still has task work outstanding, the loop ends by handing off to implementation, which is a different workflow — not by writing another status report.

## The loop

Run rounds until a terminal condition is met. A round is:

1. **Refresh state.** Never reuse results from before the human's last action:
   ```bash
   npm run ac -- feature validate <feature-id> --json
   npm run ac -- feature approval <feature-id> --json
   npm run ac -- status --json
   ```
2. **Rebuild the ledger** from that output (cleared / changed / new).
3. **Pick the highest-priority actionable blocker** (see Prioritize).
4. **Act on it** — plan fix, execution action, or the batched human ask.
5. **Go to 1.** Do not end the turn between rounds while an agent-actionable step exists.

Terminal conditions — only these end the loop:

- **Ready:** report done.
- **Approved, tasks outstanding:** hand off to `.agents/skills/feature-implementation/SKILL.md` (and later `feature-implementation-review`) with the exact tasks and their state.
- **Human-only pause:** every remaining blocker needs a human approval, human decision, or human section sign-off. Issue the complete batched ask, then pause. Resume the loop on the human's next message.
- **No-progress guard:** if two consecutive rounds leave the ledger unchanged, stop and name the single blocker, what you tried, and what the human must do. Do not spin.

Verifying a human's claim: when the human says they approved, approved something in the UI, or asks whether it is approved, **re-run `ac feature approval` before answering**. State the ledger truth from the command output, not from the claim. A human action that did not change `state.json` did not happen.

## Workflow

1. **Ask which draft feature to review.**

   ```bash
   npm run ac -- feature list --json
   ```

   Filter to features whose `status` is exactly `draft`. Show only those:

   | Feature                | ID                       | Blockers |
   | ---------------------- | ------------------------ | -------- |
   | Account Control Center | `account-control-center` | 2 errors |

   Ask the human to choose one. Do not auto-select, even when there is only one draft. Never list approved, ready, in-progress, review, verified, or completed features.

   If no draft features exist, say so and stop. If the human names a feature that is not `draft`, explain that this review workflow only covers drafts and do not inspect it.

2. **Load the selected feature.**

   Only after the human chooses:

   ```bash
   npm run ac -- feature validate <feature-id> --json
   npm run ac -- feature approval <feature-id> --json
   npm run ac -- status --json
   ```

   Read the feature's plan and state only as needed. Do not change files yet.

3. **Build the blocker ledger.**

   Group findings:
   - structural validation errors
   - unresolved open questions
   - proposed or contradictory decisions
   - unapproved or stale rubrics
   - unapproved or stale plan
   - stale or missing section approvals
   - unvalidated critical assumptions
   - blocked, stale, or `changes_required` tasks
   - warnings that do not block approval

   Use this shape:

   | Blocker   | Type           | Why it blocks                                | Owner | Action            |
   | --------- | -------------- | -------------------------------------------- | ----- | ----------------- |
   | Q-04      | Human decision | Drafts cannot have unresolved questions      | Human | Answer or remove  |
   | RUB-01 v5 | Approval       | Changed rubric has no human approval         | Human | Approve rubric    |
   | D-03      | Approval       | Proposed decision affects a must requirement | Human | Approve or reject |

   Check for contradictions, not only missing approvals: an acceptance criterion, rubric expectation, evaluation, or task description that disagrees with another section is a blocker even when validation reports no error. Compare every changed section against the sections it constrains.

4. **Prioritize.**

   Resolve in this order unless the human chooses otherwise:
   1. active claims, stale claims, or unsafe execution
   2. structural validation errors
   3. contradictions inside the plan
   4. unresolved open questions
   5. decision contradictions or supersession
   6. rubric approvals
   7. plan approval
   8. section approvals
   9. non-blocking warnings

   Do not spend time on warnings while structural errors remain. Do not ask the human for an approval while a plan fix you can make yourself is still outstanding — fix first, then ask.

5. **Disposition every blocker.**

   Each blocker must be one of:
   - **Human decision** — ask the question, then record the answer.
   - **Plan fix** — use `.agents/skills/feature-updater/SKILL.md`.
   - **Human approval** — the human uses the UI or an explicit human approval command.
   - **Execution action** — block, release, unblock, or re-context a task. Do not claim it.
   - **No action** — explain why it is informational.

   An execution action that a validator or a task reason explicitly calls for is agent work, not a human ask. Verify the premise against the repository before acting (for example, confirm that the dependencies and config a blocker cites are actually missing or present).

6. **Work one blocker at a time.**

   For a human decision:
   - ask one focused question;
   - give the concrete options;
   - state the default only if the user asks you to decide;
   - never invent an answer;
   - open it with `ac question open <feature-id> --input -` so it is tracked, then ask;
   - after the human answers, record the answer with `ac question answer <feature-id> --id Q-01 --answer <text> --by <human> --confirm-human`;
   - `ac question propose-answer` records your researched suggestion without resolving anything.

   For a plan fix:
   - use `feature-updater`;
   - validate;
   - show the diff;
   - continue the loop.

   For an approval:
   - explain exactly what must be approved and what it invalidates;
   - give the exact terminal command (the UI is an alternative, never a requirement);
   - run it yourself only when the human has explicitly instructed you to approve (see Approvals);
   - otherwise pause until the human confirms, then re-run the loop immediately.

7. **Batch the approval asks — never the questions.**

   Collect every pending **approval** (rubric, plan, section sign-off) and present them together, in the order they must run, each with its exact command. Approvals are terminal-complete; the UI is optional, never required:

   ```bash
   npm run ac -- rubric approve <feature-id> --rubric RUB-01 --by <human> --confirm-human
   npm run ac -- feature approve <feature-id> --by <human> --confirm-human \
     --confirm-problem --confirm-users --confirm-outcome --confirm-worth-building \
     [--acknowledge AS-01]
   npm run ac -- feature section-approve <feature-id> --by <human> --confirm-human \
     --section all
   ```

   `--section` accepts `summary`, `flow`, `architecture`, `tasks`, `evals`, comma lists, repeated flags, or `all`. Never tell the human they must open the UI — every approval in this workflow has a command.

   Do not drip-feed one approval per turn when the human could complete them in one pass. A plan fix invalidates section approvals, so do all plan fixes before asking for sign-offs.

   Product decisions and open questions are **not** batched. Ask them one at a time in step 6, because each answer can change the plan that the next approval would cover.

8. **Re-run the review after every change.**

   Any definition edit, task state change, or human approval returns to step 1 of the loop. Report the ledger delta: cleared, changed, or new blockers.

## Reporting shape

Report at a terminal condition, not mid-loop:

- what is now clear;
- what still needs the human, with the exact artifact;
- the current plan version and the plan version that is actually approved;
- whether the approval gate is closed and whether the feature is ready or implementable;
- the next single action, or the implementation handoff when approved.

## Guardrails

- Drive until **approved and ready**; do not stop while an agent-actionable step remains.
- Keep only `draft` features in the selection step.
- Do not inspect a feature before the human chooses it.
- Never approve a feature the human did not ask you to handle. A request to plan or implement is the standing authorization; a merge approval never is, unless the project lets agents merge.
- Do not treat "the human said it is approved" as approval; verify with `ac feature approval`.
- Do not answer open questions for the human.
- Keep asking clarifying questions for every product or scope decision; batching applies only to approvals, never to questions.
- Do not infer an answer from a commit, a prior approval, or a similar feature. Surface the conflict and ask.
- Do not edit `.agent-center/state.json` by hand.
- Do not claim or implement a task.
- Do not hide warnings; classify them.
- Do not make unrelated plan changes while clearing a blocker.
- Do not declare the plan approved because validation has no errors; approval is separate.
- Do not end the turn on a status report while a plan fix, execution action, or batched human ask is pending.
- Do not loop without progress; use the no-progress guard.

## Exit criteria

The review is complete when the feature is **ready** under the Definition of Ready, or the approval gate is closed and the remaining work is task implementation, or the only remaining blockers are human-only and the exact batched ask has been issued, or the no-progress guard fired with a named blocker.

A completed audit with unresolved actionable work is not a completed review.
