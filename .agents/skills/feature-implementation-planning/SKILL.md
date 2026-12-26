---
name: feature-implementation-planning
description: Discover a product problem, define an Agent Center feature, plan its architecture, flows, tasks, rubrics, and evaluations, validate it, and present it for human approval. Use only when the user explicitly asks to use Agent Center's feature workflow to plan or materially change a feature, or inside an Agent Center feature run; never for an ordinary request to plan, build, or change code.
---

# Feature Implementation Planning

## Outcome

Create or update authoritative TypeScript feature definitions under `$AC_FEATURE_DIR/` (`$AC_FEATURES_PATH/<feature-id>/`) and validate them. Do **not** implement the feature.

A feature is approved only when a human (or, where `features.autonomy.plan` is `agent`, the agent with `--agent-approved`) has reviewed the problem, users, outcome, critical assumptions, acceptance criteria, rubrics, evaluation methods, and decisions. The planning agent can propose everything, but it approves its own success criteria only when the project lets agents decide plans.

Read the repository `AGENTS.md`, `CODING_PRACTICES.md`, and `integrations/agent-center/AGENTS.md` before planning.

## Workflow

1. **Understand the request.** Restate the user problem and the requested feature. Search existing features:

   ```bash
   npm run ac -- feature list --json
   ```

   Update an existing feature rather than creating a duplicate. If the request is only a question or exploration, do not create a feature.

2. **Inspect the existing repository before designing.** Read relevant routes, screens, components, data hooks, integrations, tests, and skills. Verify that every proposed `reuse` path exists. Use the real path and the real component API. Do not propose files that duplicate existing behavior.

### Data and service gate

Before defining screens and tasks, establish for every page or action that reads, writes, sends, or stores something:

- source of truth (Supabase table, local storage, or external service);
- records and schema direction;
- read and write paths;
- permissions and RLS/server checks;
- selected vendor or service;
- required server endpoints, secrets, webhooks, or jobs;
- fallback when the service is missing or failing.

Ask the user to choose when the answer is not already in the repository. If the service or persistence decision is deferred, record it as a blocking unknown; do not invent a provider-neutral integration, a partial `data/` folder, or a fabricated not-configured implementation. See `.agents/skills/feature-planner/references/data-and-service-questions.md`.

3. **Establish product discovery.** Record:
   - problem statement;
   - target users and roles;
   - user needs and pain points;
   - desired user outcome;
   - business outcomes;
   - evidence;
   - assumptions;
   - open questions;
   - constraints and explicit non-goals;
   - success metrics.

   Distinguish evidence from assumptions. Evidence entries must name an observed source such as a repository observation, analytics export, support ticket, or interview. Never invent interviews, user research, analytics values, or business evidence. If no customer evidence exists, leave `evidence` empty and say so. Mark assumptions `unvalidated` when they are unproven. Mark critical assumptions with `impact: 'critical'`.

4. **Define user needs and requirements.** Give every user need a stable `UN-xx` id and every requirement a stable `REQ-xx` id. A requirement must trace to a user need unless it is an explicit constraint. Do not duplicate requirement text in tasks; reference the stable ids.

5. **Define acceptance criteria.** Every requirement needs at least one observable `AC-xx` criterion. Each criterion references its requirements and specifies an automated or manual verification method. Keep criterion ids stable when refining wording.

6. **Define screens and flows.** Use stable `SCR-xx` and `FLOW-xx` ids. Flows contain real screen transitions and conditions. Only include Figma references that were actually provided and verified. If no Figma source exists, omit the reference and record that as a limitation; do not fabricate node ids or URLs.

7. **Define tasks and file ownership.** Use `T-xx` ids and `dependsOn` for sequencing. Each task references acceptance criteria, requirements, screens, decisions, and rubric criteria. List only the files the task owns:
   - `create` for new files;
   - `modify` for existing files;
   - `reuse` for existing files another task or module owns.

   Classify every planned path before writing it:
   - vendor SDK, client, credentials, or adapter → `integrations/<vendor>/`, only when that vendor is actually selected;
   - Supabase-table or local-storage domain → `data/<domain>/` with `<domain>.schema.ts`, `<domain>-seed.ts`, `ui/`, and `utils/`;
   - page-specific presentation with no vendor or persisted data → `app-components/`;
   - reusable presentation → `components/`;
   - route composition → `app/`.

   Do not invent `integrations/<generic-domain>/` or a partial `data/<domain>/` just to hold a future provider.

   Verify every `modify` and `reuse` path exists. Never assign the same writable file to two tasks. Mark independent tasks parallelizable only when their dependencies and files do not conflict.

8. **Record architectural decisions.** Use `D-xx` ids. Record context, selected approach, alternatives, trade-offs, rationale, affected requirements and tasks, and status. Decisions that affect must requirements need human approval. A superseded decision must name its replacement.

9. **Define rubrics.** Use `RUB-xx` ids and stable `RC-xx` criteria. Include expectation, weight, critical flag, evidence requirements, evaluation ids, and requirement ids. At least one criterion should be critical unless the plan explains why none are. Critical criteria must have evaluation coverage.

10. **Define pre-release evaluations.** Use `E-xx` ids. Each specifies what is evaluated, requirements, rubric criteria, method, expected outcome, evidence required, and applicable tasks. Methods include automated tests, agent review, Playwright, Figma comparison, agent-device, manual review, analytics, or other. Passing results will require the declared evidence.

11. **Define production evaluations.** Use `PE-xx` ids. Link a real product or business outcome, metric name and description, data source, baseline when known, target, measurement window, responsible reviewer, and requirements. Do not invent measurements. If no analytics provider is connected, mark the definition pending and record a manual measurement plan.

12. **Write small TypeScript files.** A feature may be split:

    ```text
    $AC_FEATURES_PATH/<feature-id>/
    ├── feature.ts
    ├── discovery.ts
    ├── requirements.ts
    ├── acceptance-criteria.ts
    ├── flows/screens.ts
    ├── flows/flows.ts
    ├── tasks/index.ts
    ├── tasks/T-01.ts
    ├── rubrics/rubrics.ts
    ├── evals/evaluations.ts
    ├── evals/production-evaluations.ts
    ├── decisions/decisions.ts
    └── .agent-center/state.json   # runtime state, approvals, runs
    ```

    Only create directories that are needed.

    Import helpers from:

    ```ts
    import {
      defineFeature,
      defineTask,
      defineRubric,
      defineEvaluation,
      defineProductionEvaluation,
      defineDecision,
    } from '@agent-center/schemas/define'
    ```

    Definitions must be declarative. Do not add functions, classes, loops, arbitrary imports, `process` access, filesystem access, network calls, or side effects. Agent Center statically parses the object literals and validates them with Zod; unsupported expressions become diagnostics.

13. **Validate.** Run:

    ```bash
    npm run ac -- feature validate <feature-id> --json
    ```

    Fix every error. Read warnings. A warning is not automatically safe to ignore: critical unvalidated assumptions, missing success metrics, unapproved decisions, and missing evaluation coverage must be shown to the human approver.

14. **Present the plan for human approval.** Show:
    - problem, target users, desired outcome;
    - evidence versus assumptions;
    - open questions and constraints;
    - requirements and acceptance criteria;
    - screens, flows, and file plan;
    - tasks, dependencies, and parallelizable work;
    - rubric criteria, especially critical ones;
    - evaluation methods and evidence expectations;
    - decisions and trade-offs;
    - success metrics.

    The human approves in the UI Summary tab or with:

    ```bash
    npm run ac -- feature approve <feature-id> \
      --by "<human name>" --confirm-human \
      --confirm-problem --confirm-users --confirm-outcome --confirm-worth-building \
      --acknowledge AS-01 --note "<what was reviewed>"
    ```

    Agents must not run the approval command on the human's behalf, must not mark a rubric approved, and must not claim a task against an unapproved plan.

15. **After approval.** Verify:
    ```bash
    npm run ac -- feature approval <feature-id> --json
    npm run ac -- task ready <feature-id> --json
    ```
    Report the plan version, implementation tasks, ready tasks, and any remaining nonblocking considerations. Do not implement the feature.

## Plan changes and change control

Any change to discovery, requirements, acceptance criteria, screens, flows, tasks, files, rubrics, evaluations, or decisions changes the plan version. The previous approval becomes stale and blocks claiming until a human re-approves.

- Do not silently edit approved criteria. Bump the rubric `version` when approved criteria change.
- Do not delete evaluation history. Add a new definition or a remediation task instead.
- Do not override an approved decision. Supersede it with a replacement and record the change.
- If a new implementation need is discovered during planning, update the plan and re-present it.

## Creating an entirely new feature

Use a lowercase kebab-case id. Create only the files needed. Start with `feature.ts` and split when a file would become hard to review. Run discovery validation before opening the approval gate. Never copy the example feature blindly; every requirement, assumption, and evaluation must describe the actual request.

## Evidence and honesty rules

- Do not fabricate customer interviews, research notes, analytics values, business metrics, screenshots, Figma links, or evaluation results.
- Technical repository observations are valid evidence, but label them as repository observations, not user research.
- Unvalidated assumptions stay visible even after approval. The approval records acknowledgement, not proof.
- Success criteria must be human-approved. A passing score cannot override a failed critical criterion.

## Data, access, and persistence

Before changing data shapes, explain read/write patterns, ownership, validation, cardinality, and queries. Prefer existing tables and columns. Do not add a database or backend service for Agent Center itself; it uses repository files and `.agent-center/state.json`.

## Verification planning

For each acceptance criterion, record a reproducible check with an observable assertion. Use the repository's real commands or replay paths. A manual-only check must explain why automation is unsuitable and give repeatable evidence instructions. Do not claim a check ran during planning.

## Final check

- Every requirement traces to a user need or an explicit constraint.
- Every requirement has acceptance criteria.
- Every acceptance criterion is assigned to a task.
- Every task has an owner-visible file scope and dependencies.
- Every critical rubric criterion has an evaluation.
- Every must requirement has an evaluation.
- Every reuse path exists.
- No duplicate ids, missing references, dependency cycles, invalid screen transitions, or conflicting file ownership.
- Critical assumptions and unresolved blocking questions are visible.
- A human approved the current plan version and rubric versions, or the plan is explicitly waiting for approval.
