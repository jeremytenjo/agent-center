---
name: feature-implementation-review
description: Review implemented Agent Center tasks against approved requirements, rubrics, and evaluation definitions; capture evidence; record findings and evaluation runs; and verify or return work for changes. Use only when the user explicitly asks to use Agent Center's feature workflow to review or verify feature tasks, or inside an Agent Center feature run; never for an ordinary request to plan, build, or change code.
---

# Feature Implementation Review

## Outcome

Determine whether implemented work satisfies the approved acceptance criteria and quality rubric, and whether it appears to solve the intended product problem. Record evidence, findings, rubric outcomes, and evaluation runs. Verify only when all required checks and evidence gates pass. The implementer may self-review under the repository’s standing human authorization unless a later instruction requires independent review.

Read the repository `AGENTS.md`, `CODING_PRACTICES.md`, and `integrations/agent-center/AGENTS.md` before acting.

## Workflow

1. **Retrieve the approved contract.**

   ```bash
   npm run ac -- feature approval <feature-id> --json
   npm run ac -- feature show <feature-id> --json
   npm run ac -- rubric list <feature-id> --json
   npm run ac -- eval list <feature-id> --json
   npm run ac -- decision list <feature-id> --json
   ```

   Confirm the task was implemented under the current plan version. If the plan changed after implementation, do not verify; return the task for change and re-review against the new approved plan.

2. **Inspect the implemented task.**

   ```bash
   npm run ac -- task show <task-id> --feature <feature-id> --json
   ```

   Confirm:
   - the task is `implemented` or `in_review`;
   - the claimant/session and implementation history are consistent;
   - changed files are inside the approved file scope;
   - no approved decision was contradicted;
   - no unplanned dependency was introduced without approval.

   Inspect the actual diff and surrounding code. Do not rely on the implementation agent's summary alone.

3. **Start review.**

   ```bash
   npm run ac -- task start-review <task-id> --feature <feature-id> \
     --by "<reviewer>" --session "<review session>" --json
   ```

   Use an independent reviewer when requested or available; otherwise the implementer may review under the repository’s standing human authorization. Agent Center requires `--allow-self-review` for self-verification. See **Self-verification** below. Self-verification never relaxes the evidence gates.

4. **Execute applicable evaluations.** Use the definitions, not ad-hoc checks:
   - run automated tests with the repository's real commands;
   - use Playwright for web behavior when appropriate;
   - use agent-device for native flows when appropriate;
   - use Figma MCP tooling when the approved plan includes real Figma references;
   - inspect accessibility, failure, empty, loading, and recovery states;
   - check both technical correctness and whether the behavior matches the intended product outcome.

   Load the applicable Figma, Playwright, or agent-device skill before using its tools. Do not invent screenshots, recordings, metrics, or pass results.

5. **Capture evidence.** Store evidence paths or URLs that a human can inspect:
   - screenshots and recordings;
   - logs and traces;
   - test command output;
   - the persisted state row or file relevant to the behavior;
   - Figma node references when visual comparison was approved.
     Keep generated artifacts out of the feature definition directories. Reference them from the evaluation run.

6. **Record each evaluation run.**

   ```bash
   npm run ac -- eval record <feature-id> --input <run.json> --json
   ```

   The JSON must include the evaluation id, result, evaluator, findings, evidence, remediation task ids, and optional score or git revision. A passing result is rejected when the evaluation declares required evidence and none is supplied. A passing result is also rejected when the run records error or critical findings.

   When the evidence comes from an agent run, include optional `harness` metadata: agent, provider, model, session id, trace id, attempt, tool-call count, retry count, duplicate-tool-call count, latency, context tokens, and stop reason. This makes harness/model quality comparable across runs.

   If a run fails, is partial, blocked, or inconclusive, freeze it as a regression case so it can be replayed in CI:

   ```bash
   npm run ac -- eval promote <feature-id> <run-id> --by "<reviewer>" \
     --command "<failing command that must pass after the fix>" \
     --title "<short regression title>" --json
   ```

   Passing and pending runs are rejected. Each run can produce one case. `npm run test:regressions` runs every case in CI; a case without a command fails the runner.

   Record production evaluations separately, and only with observed data:

   ```bash
   npm run ac -- production record <feature-id> --input <production-run.json> --json
   ```

   If no analytics provider is connected, leave the production evaluation pending or record a manual measurement with supporting evidence. Do not claim an outcome from intuition.

7. **Evaluate rubric criteria.** For every applicable rubric criterion:
   - confirm the evidence directly addresses the expectation;
   - mark critical failures explicitly;
   - do not average away a failed critical criterion;
   - record the rubric versions used by the run.

   A high overall score is not a pass when a critical criterion fails.

8. **Decide the task outcome.**

   **Pass:** Verify only after all applicable evaluation runs have passing latest results:

   ```bash
   npm run ac -- task verify <task-id> --feature <feature-id> \
     --by "<reviewer>" --model "<reviewer model>" --provider "<provider>" \
     [--allow-self-review] --note "<evidence summary>" --json
   ```

   Verification rechecks the changed-file scope. High-risk tasks require at least two applicable evaluations and a reviewer model different from the implementation model, unless self-verification is authorized and the run passes `--allow-self-review`.
   Verification records the reviewer, time, and history. It does not claim that the production outcome was achieved.

   **Fail or incomplete:** Return the task for changes:

   ```bash
   npm run ac -- task rework <task-id> --feature <feature-id> \
     --by "<reviewer>" --reason "<concrete unmet criterion>" --json
   ```

   Record findings and remediation task ids on the evaluation run. Do not silently edit the implementation agent's notes or mark a failed task verified.

9. **Propose remediation through the plan.** If new implementation work is required:
   - add remediation task definitions through the planning skill and re-validate;
   - reference the new task ids from the evaluation findings;
   - if success criteria must change, bump the rubric version and obtain a new human approval;
   - changing a plan invalidates the current approval until a human re-approves.

10. **Check feature completion.** A feature is technically verified only when all required tasks are verified and required pre-release evaluations pass. A feature may be technically verified yet still fail its product outcome. Record production evaluations separately and keep those states distinct:
    - technical verification: the implementation behaves correctly;
    - product outcome: the deployed feature solved the intended problem.

11. **Report.** Include:
    - task and feature ids, plan version, rubric versions;
    - evaluation ids and run ids;
    - exact commands executed;
    - pass/fail results and critical failures;
    - evidence locations;
    - findings and remediation tasks;
    - whether the task was verified or returned for changes;
    - any remaining limitations, missing evidence, or unmeasured production outcomes.

## Self-verification

The repository’s human owner authorizes self-verification by default. Honor any later instruction requiring an independent reviewer.

- Start review and verify with the same identity that implemented the task, and pass `--allow-self-review` to `ac task verify`.
- The flag waives implementer/reviewer separation and, for that run, the high-risk model-inversion check, because the reviewer is the implementation model by definition.
- It waives **nothing** else: the task must be `in_review`, every applicable evaluation needs a passing run for the current plan version, evidence must be recorded before the pass, and changed files must stay inside the task scope. Missing evidence still blocks verification.
- Record `--model`/`--provider` as the actual reviewing model, and say plainly in the note and the report that the verification was a self-review.

## Honesty rules

- Do not fabricate passing results, evidence, screenshots, recordings, analytics, or user feedback.
- Do not claim a check ran if it did not.
- Do not verify a task without recorded evidence, and without either reviewer separation or authorized self-verification.
- Do not treat a passing average as sufficient when a critical criterion fails.
- Do not claim the product problem was solved from pre-release checks alone.
- Do not use Backlog.md, SQLite, or a separate backend for review state. Use Agent Center core and `.agent-center/state.json`.

## When the feature has production evaluations

After deployment, measure the defined metrics using the existing analytics integration. Record:

- feature version and deployment or git revision;
- measurement period;
- observed metrics and baseline;
- supporting evidence;
- outcome assessment;
- follow-up decision.

If the data is insufficient, record `inconclusive` or leave it pending. Never infer user outcomes from implementation quality.
