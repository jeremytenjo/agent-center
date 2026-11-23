---
name: feature-updater
description: Update an existing Feature Manager feature from a natural-language change request. Use when a user asks to add, remove, rename, split, or change an existing feature's requirements, flows, screens, tasks, file scope, rubrics, evaluations, or decisions.
---

# Feature Updater

## Outcome

Turn a natural-language change request into an implementation-ready update to an existing feature, preserving stable IDs and the approval model. Work with the human through the plan diff, decisions, review, approvals, and remaining readiness blockers; continue across their responses until the feature is ready to start implementation. Do **not** implement it or approve on your own initiative; when the human explicitly instructs this workflow to approve, run the approval commands and re-validate (see step 9).

Use `.agents/skills/feature-plan-review/SKILL.md` when the request is primarily about clearing blockers rather than changing scope.
Use `.agents/skills/feature-planner/SKILL.md` to clarify ambiguous product intent. Use `.agents/skills/feature-implementation-planning/SKILL.md` for the feature-definition format and validation rules.

## Workflow

1. **Resolve the feature.**

   ```bash
   npm run fm -- feature list --json
   ```

   Identify the exact feature ID. If the request names no feature or could match more than one, ask. Never create a duplicate feature for an update request.

2. **Read the current contract and execution state.**

   ```bash
   npm run fm -- feature approval <feature-id> --json
   npm run fm -- feature validate <feature-id> --json
   npm run fm -- status --json
   ```

   Inspect the affected files under `$FM_FEATURE_DIR/` (`$FM_FEATURES_PATH/<feature-id>/`). Do not read the whole repository unless the change requires it.

3. **Apply the safety gate.**

   - If any task is actively claimed, stop. Ask the human to block or release the claim before changing the plan.
   - If the feature is `verified` or `completed`, ask whether to reopen it before changing scope.
   - If the requested change is really a new feature, use the feature planner instead.
   - If the request conflicts with an approved decision, do not silently override it.

4. **Clarify before editing.**

   Ask only the questions that materially change the plan:

   - What exactly changes?
   - What must stay the same?
   - Which users/requirements/tasks are affected?
   - Does this change data, persistence, a vendor, a server endpoint, security, legal, billing, or a destructive action?
   - Is this a scope increase, or a replacement of existing scope?
   - Should previously implemented work be re-reviewed rather than discarded?

   For data-backed changes, use `.agents/skills/feature-planner/references/data-and-service-questions.md`.

5. **Map the impact.**

   Before writing, list:

   - discovery sections;
   - requirements and acceptance criteria;
   - screens and flows;
   - tasks, dependencies, and writable files;
   - rubrics and rubric versions;
   - evaluations and production metrics;
   - decisions and supersession;
   - repository constraints.

   If a section is unaffected, say so. Do not infer a change to a section that the request does not justify.

6. **Edit the plan safely.**

   - Change only `$FM_FEATURE_DIR/`. Inside an Agent Center feature agent, the plan lives at `$FM_FEATURE_DIR/`, not in the agent worktree; edit that path and validate with `"$FM_CLI" feature validate <feature-id> --json`.
   - Preserve existing IDs unless the ID itself is wrong.
   - Bump a rubric version when approved criteria change.
   - Supersede decisions rather than rewriting approved ones. Record decision changes as drafts, not source edits:
     - `fm decision propose <feature-id> --input -` for a new decision;
     - `fm decision supersede <feature-id> --from D-02 --input -` for a replacement;
     - `fm decision withdraw <feature-id> --draft D-05` for your own stale proposal.
       A draft does not change the plan version. The human accepts it with `fm decision accept ... --by <human> --confirm-human`, then approves it. Never accept or approve a draft yourself.
   - Record open questions with `fm question open <feature-id> --input -`; do not answer them for the human.
   - Update task file scope and dependencies when files move.
   - Remove orphaned references and add missing coverage.
   - Do not edit `.feature-manager/state.json`.
   - Do not change application code. This skill updates the plan, not the implementation.

7. **Validate.**

   ```bash
   npm run fm -- feature validate <feature-id> --json
   ```

   Fix all structural errors. Approval errors `FM224`, `FM225`, and `FM226` are expected after changing a plan or rubric; they remain until a human re-approves. Do not edit state to clear them. Treat warnings as review items, not as noise.

8. **Show the diff.**

   ```bash
   git diff -- "$FM_FEATURE_PATH"
   ```

   Summarize:

   - what changed;
   - what stayed the same;
   - the previous and new plan versions;
   - affected tasks and approvals;
   - any previously implemented task that now needs re-review;
   - any open questions.

9. **Request human re-approval.**

   The plan change invalidates the previous plan approval and section approvals. The human must re-approve:

   - plan;
   - rubrics;
   - decisions;
   - Summary, Flow, Architecture, Tasks, and Evals sections as applicable.

   Once the diff is reviewable and all fixable validation issues are resolved, identify the specific pending approvals and explicitly ask the human whether they want you to approve them. Batch the approval request so the human can sign off in one response; explain that their instruction authorizes you to record the approvals. Do not merely say approval is required or leave commands for the human to run. Wait for an explicit response before recording approval.

   When the human explicitly instructs this workflow to approve (for example "approve it", "run the approvals"), run the applicable commands yourself in this order and re-validate after each step:

   ```bash
   npm run fm -- rubric approve <feature-id> --rubric RUB-01 --by <human> --confirm-human
   npm run fm -- feature approve <feature-id> --by <human> --confirm-human \
     --confirm-problem --confirm-users --confirm-outcome --confirm-worth-building \
     [--acknowledge AS-01] --skip-rubrics
   npm run fm -- feature section-approve <feature-id> --by <human> --confirm-human --section all
   ```

   Include any applicable decision approvals in the request and use `npm run fm -- decision approve ... --confirm-human` for each explicitly approved decision. Resolve product questions before requesting approval; do not treat an answer to a product question as approval.

   Use the approver name the human gives, or the name on the feature's most recent human approval. This mirrors the `feature-plan-review` exception in `AGENTS.md`: approval records `actor: 'human'`, so the human's instruction is the sign-off. Never approve without it, never infer it, and report the resulting plan version and validation state afterwards.

10. **Continue until ready for implementation.**

    After each human answer or approval, refresh validation, approval, and task state. Apply agreed changes, resolve agent-actionable blockers, and ask focused questions for remaining human decisions. Repeat review and approval when a further plan change invalidates sign-off. Follow the readiness criteria and blocker-resolution guidance in `.agents/skills/feature-plan-review/SKILL.md` for this already-selected feature; do not restart its feature-selection step. Pause only when a human response or an external action is needed, and resume when it arrives.

    When the approval gate is closed, task state is safe and reconciled, and remaining warnings are classified, report that the feature is ready and identify the next task. Hand off to `.agents/skills/feature-implementation/SKILL.md` for implementation. Do not claim or implement a task as part of this workflow.

## Impact table

Include this in the response:

| Area                    | Change | IDs affected | Follow-up |
| ----------------------- | ------ | ------------ | --------- |
| Discovery               |        |              |           |
| Requirements / criteria |        |              |           |
| Screens / flows         |        |              |           |
| Tasks / files           |        |              |           |
| Rubrics                 |        |              |           |
| Evaluations             |        |              |           |
| Decisions               |        |              |           |

## Guardrails

- Never approve a feature the human did not ask you to handle. The change request is the standing authorization; report the plan version and validation state after recording approvals.
- Do not claim or implement a task.
- Do not edit feature execution state by hand.
- Do not change files outside the target feature directory.
- Do not silently delete an approved requirement, rubric, decision, or evaluation.
- Do not keep a stale plan version.
- Do not treat a status change as a plan change.
- Do not stop at a proposed change, approval request, or status report while an agent-actionable readiness step remains.

## Final check

- The feature and requested change are unambiguous.
- Active claims were handled before editing.
- Every affected section and task is listed.
- IDs were preserved or intentionally superseded.
- Rubric and decision version rules were followed.
- Validation passes.
- The diff is shown and summarized.
- The human has explicitly approved the current plan and applicable artifacts, and the approval records and readiness state have been checked; otherwise, the specific human or external blocker is clear and the workflow resumes after it is resolved.
- No implementation was started.
