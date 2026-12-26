---
name: feature-implementation
description: Implement and verify ready work from an approved Agent Center plan, continuing through routine blockers and task handoffs. Use only when the user explicitly asks to use Agent Center's feature workflow to implement an approved feature or task, or inside an Agent Center feature run; never for an ordinary request to plan, build, or change code.
---

# Feature Implementation

Deliver the requested approved feature or task end to end. Continue through ready tasks, implementation, evaluations, review, and verification without stopping for routine transitions. Read `AGENTS.md`, `CODING_PRACTICES.md`, and `integrations/agent-center/AGENTS.md` first.

## Authorization and boundaries

- The human authorizes self-review by default. Follow the stop policy’s required evidence and finish conditions, and continue resolving failures without repeatedly asking permission. A later explicit user instruction takes precedence.
- **Approvals are part of the run, not a checkpoint.** The request to implement a feature is standing authorization to record its plan, rubric, decision, and section approvals with `--by <git config user.name>`. Do not stop to ask the human for them, and do not ask them to run the commands. The only question you bring back is whether to merge the finished feature.
- Resolve routine blockers, tooling issues, and scope reconciliation yourself. Preserve others' work and audit the complete original change range, including commits made during a claim. Do not reset or re-claim merely to conceal changes from a scope check; record the original baseline and identify the full diff for review. Use Agent Center commands for state transitions, and preserve ownership and evidence gates.
- Ask the human only for a consequential product decision, missing access or external setup, or the merge approval. Plan, rubric, decision, and section approvals are covered by the standing authorization above. Before asking, complete independent work and make the decision or approval concrete and reviewable.
- Never infer permission for destructive or irreversible actions, external messaging, or changes to the approved plan. Approve a plan, rubric, decision, section, reopen or merge only when the human explicitly instructed it or `features.autonomy` (or a delegation from the chat) lets agents decide it; then use `--agent-approved`. When `ac task complete` reports a scope request, the person answers it in the chat. Do not fabricate tests, evidence, or product outcomes.

## Run the feature to completion

An implementation run owns the **whole** feature, not the first task. Do not hand back at `verified`, and do not stop for a status report while an agent-actionable step remains.

1. **Claim before writing.** `ac task claim` records the baseline revision. Any code committed before the claim falls outside it, so `captureVerifiedRevision` finds no diff and the task can never be verified without a second in-scope commit. Claim, then write.
2. **Work every ready task.** After a task verifies, re-read `ac task ready` and continue with the next one until every task is verified. Stop only for a real blocker (approval, access, an unresolved conflict).
3. **Verify with evidence.** Record the evaluation runs for the current plan and verify each task in the same session; keep the logs under `review/<feature-id>/<task-id>/`.
4. **Ship it.** When all tasks are verified, merge the verified revisions into local `main` (the approved merge flow when present) so the merge gate reports `merged`. A feature is not done at `verified`.
5. **Archive it.** A merged feature archives automatically through the approved merge; otherwise run `ac feature archive <feature-id> --by <human> --reason <text>`. Report the archived, read-only end state.
6. **Respect the planned file scope.** If a file the work genuinely needs is missing from the task's scope, do not implement around it: stop and use the `feature-updater` workflow, then re-approve. That is cheaper than an out-of-scope rejection or a second approval round discovered late.

The finished deliverable of an implementation run is a merged, archived feature with its evidence recorded — not a task in `in_review` and not a summary of where things stand.

## Workflow

1. **Identify and validate the feature.** If named, use it. Otherwise list ready or in-progress features with `npm run ac -- feature list --json` and ask only if the intended feature cannot be inferred. Run `npm run ac -- feature approval <feature-id> --json` and `npm run ac -- feature validate <feature-id> --json`. Do not implement a draft, stale, unapproved, or invalid plan or one with an unresolved critical evaluation failure. Resolve agent-owned issues and prepare any necessary plan changes for human review and approval.

2. **Select ready work.** Run `npm run ac -- task ready <feature-id> --json`. Select a ready task with verified dependencies and no conflict with another claim. When the user asked for the whole feature, continue to subsequent ready tasks after verification. If nothing is ready, resolve agent-actionable blockers; report any actual dependency or approval blocker that cannot be resolved.

3. **Read the task contract.** Retrieve `npm run ac -- context <task-id> --feature <feature-id> --json`. Read its acceptance criteria, files, decisions, rubric, evaluations, dependencies, and stop policy. Inspect declared files, reusable components, and relevant tests before editing. Respect evidence and finish conditions and the repository's authorization and scope rules; apply the standing authorization above to self-review.

4. **Claim and implement.** Claim with `npm run ac -- task claim <task-id> --feature <feature-id> --agent <name> --session <id> --model <model> --provider <provider> --json`, using known metadata and an expected revision when acting on one. Keep the returned session. Never force, steal, or use another agent's claim. Change only writable files and reuse existing components. Do not add unapproved dependencies, services, or database changes. If a scope or plan change is necessary, prepare it using the appropriate planning workflow and obtain required human approval before implementing it.

5. **Validate and complete.** Run applicable tests, type checks, lint, and builds; address failures. Use `npm run ac -- task complete <task-id> --feature <feature-id> --agent <name> --session <id> --note <summary> --json` only when the implementation is complete and working. If completion reports a scope conflict, inspect and preserve the relevant changes, resolve it without obscuring the original diff, and seek human approval only when the plan genuinely needs to change. If a task cannot proceed, block or release it through the CLI with a concrete reason; never edit state JSON by hand.

6. **Review and verify.** Continue with `.agents/skills/feature-implementation-review/SKILL.md`. Prefer an independent reviewer when explicitly requested or available. Otherwise the implementer may review and verify using `--allow-self-review` under the human's standing authorization. Inspect the complete implementation diff and approved contract; run each applicable evaluation, capture real evidence, record evaluation runs for the current plan, and start review before verification. The flag waives reviewer separation and model inversion only; it does not waive evidence, scope, current-plan, or task-state gates. Fix agent-actionable findings and rerun affected checks. Do not mark work verified if evidence is missing or checks fail.

7. **Finish or report a real blocker.** Continue until all requested tasks are verified or an actual decision, access, approval, or tool limitation prevents progress. Report the feature and task status, plan version, relevant changes and reused components, tests and evidence, whether review was independent or self-review, and remaining limitations. Distinguish technical verification from an observed production outcome. If human action is required, specify the action, the concrete source of the blocker, and what happens afterward.
