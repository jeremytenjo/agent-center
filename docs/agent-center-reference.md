# Agent Center

> **Naming:** Agent Center is the product and the name of its planning and verification subsystem. The package, CLI, MCP server, and feature data all use that name.

Agent Center is an agent-first system for discovering, planning, implementing, visualizing, and verifying software features. The standalone UI is built with **React, Tailwind CSS v4, and shadcn/ui** (`radix-nova` preset). One authoritative feature model powers:

- a standalone Vite + React + Tailwind CSS + shadcn/ui human interface;
- an `ac` CLI;
- an MCP server for coding agents.

The goal is software that solves real user problems, not merely completed tasks. A feature can be technically verified and still fail its product outcome; Agent Center keeps those states distinct.

## Setup

From the repository root:

```bash
cd integrations/agent-center
npm install
cd ../..

npm run dev                 # starts Agent Center with Supabase and Expo
npm run agent-center:dev # starts only the Agent Center server
```

Open <http://127.0.0.1:5174>. `npm run dev` starts Agent Center from `scripts/dev.ts` and restarts it if port 5174 already has a running Agent Center server.

The dev server exposes the Agent Center API. `npm run agent-center:build` builds the UI, and `npm run agent-center:preview` serves the preview with the same API plugin. The built `dist/` is not a standalone backend: static hosting without the API cannot read repository data.

The UI stack is configured through `components.json`, `@tailwindcss/vite`, and `src/app/styles.css`. shadcn components live in `src/components/ui/`. Imports use relative paths; there is no path alias.

### UI system

- Tailwind CSS v4 with shadcn/ui (`radix-nova`), Inter Variable, and JetBrains Mono.
- Dark, neutral surfaces with one cyan accent; semantic `success`, `warning`, `info`, and `destructive` tokens.
- The interface follows the [ui-skills](https://github.com/ibelick/ui-skills) baseline: sentence-case labels, accessible Radix primitives, structural skeletons, one clear action per empty state, no gradients/glow, `text-balance` headings, `text-pretty` copy, and restrained motion.
- The light editorial theme of the ui-skills site is not applied; Agent Center keeps its established dark identity.

Other commands:

```bash
npm run agent-center:check   # TypeScript type check
npm run agent-center:test    # focused Node tests
npm run ac -- --help            # CLI help
```

## Project layout

Projects configure Agent Center with one declarative `agent-center.config.ts`, found anywhere inside the project. Its `features.path` defaults to `features` and is always resolved from the project root. State and attachments stay under the configured folder.

```text
<features.path>/
└── user-onboarding/
    ├── feature.ts
    ├── discovery.ts
    ├── requirements.ts
    ├── acceptance-criteria.ts
    ├── flows/
    │   ├── screens.ts
    │   └── flows.ts
    ├── tasks/
    │   ├── index.ts
    │   └── T-01.ts
    ├── rubrics/rubrics.ts
    ├── evals/
    │   ├── evaluations.ts
    │   └── production-evaluations.ts
    ├── decisions/decisions.ts
    ├── state.json
    └── merge-reviews.json
```

- Feature definitions are declarative TypeScript.
- `state.json` holds execution state, human approvals, and append-only evaluation history, and `merge-reviews.json` the feature's merge reviews. Both are committed. The feature's agents and chat history are machine-local, in the project's app data folder.
- `<features.path>/user-onboarding/` is a realistic example. Its approval record is **seeded demo data** (`Example reviewer (seeded demo)`), not a real product approval. Replace it before using the example as an implementation contract.
- `<features.path>/test-lab/` is an intentionally unapproved, high-risk fixture for testing approval, risk, scope, and model inversion. Approve it only after reviewing it as a human; it is not a production feature.

## TypeScript definition system

Agent Center ships `@agent-center/schemas/define`. When a project's config or feature definition imports it, Agent Center installs a stamped, types-only copy so editors and `tsc` resolve the helpers; the definitions are still parsed statically and never executed. `npm run contracts:generate` in the Agent Center repository regenerates the public types from the Zod schemas.

```ts
import { defineFeature, defineTask } from '@agent-center/schemas/define'

export default defineFeature({
  id: 'user-onboarding',
  title: 'User Onboarding',
  status: 'ready',
  description: 'Help new users complete their initial account setup.',
  discovery: {
    problem: 'New users abandon onboarding before completing their profile.',
    targetUsers: ['Newly registered users'],
    desiredOutcome: 'Users can complete or resume onboarding successfully.',
    evidence: [],
    assumptions: [
      {
        id: 'AS-01',
        description: 'Resuming reduces abandonment.',
        status: 'unvalidated',
        impact: 'critical',
      },
    ],
  },
  requirements: [
    {
      id: 'REQ-01',
      title: 'Resume onboarding',
      description: 'Returning users resume at their saved step.',
      priority: 'must',
      userNeedIds: ['UN-01'],
    },
  ],
  acceptanceCriteria: [
    {
      id: 'AC-01',
      description: 'A returning user resumes at the correct step.',
      requirementIds: ['REQ-01'],
    },
  ],
})
```

Tasks use stable ids and reference requirements instead of duplicating them:

```ts
import { defineTask } from '@agent-center/schemas/define'

export default defineTask({
  id: 'T-02',
  title: 'Implement Profile Screen',
  description: 'Implement the approved profile screen.',
  dependsOn: ['T-01'],
  acceptanceCriteria: ['AC-01'],
  requirementIds: ['REQ-01'],
  files: [
    { path: 'app-components/ProfileScreen.tsx', operation: 'create' },
    { path: 'components/Button/Button.tsx', operation: 'reuse' },
  ],
})
```

### Safe loading

Feature definitions are never compiled or executed. `StaticModuleLoader` parses a restricted TypeScript AST subset:

- string, number, boolean, null, template, array, and object literals;
- local `const` values;
- relative local imports;
- `defineFeature`, `defineTask`, `defineRubric`, `defineEvaluation`, `defineProductionEvaluation`, and `defineDecision` identity calls;
- `as const`, `satisfies`, and parentheses.

Functions, classes, loops, property access, arbitrary calls, package imports, `process`, filesystem access, and top-level side effects produce diagnostics. Loaded values are validated with Zod.

## CLI

Run through the root script:

```bash
npm run ac -- status                      # cross-feature "what needs attention"
npm run ac -- status --json               # stable JSON envelope

npm run ac -- feature list --json
npm run ac -- feature show user-onboarding --json
npm run ac -- feature validate user-onboarding --json
npm run ac -- feature rename user-onboarding --title "User onboarding" --json
npm run ac -- feature approval user-onboarding --json
npm run ac -- discovery show user-onboarding --json

npm run ac -- task list user-onboarding --json
npm run ac -- task ready user-onboarding --json
npm run ac -- task show T-02 --json
npm run ac -- context T-02 --feature user-onboarding --json

npm run ac -- rubric list user-onboarding --json
npm run ac -- eval list user-onboarding --json
npm run ac -- eval promote user-onboarding <run-id> --by "Your Name" \
  --command "npm run test:feature -- user-onboarding" --json
npm run ac -- decision list user-onboarding --json
npm run ac -- architecture user-onboarding --json
npm run ac -- branch prune --dry-run --json
npm run ac -- branch prune --feature user-onboarding --json
```

**Create feature** on the Features page (top right) or in the Agent Center sidebar opens one dialog. It asks for a brief and, optionally, the model and effort to plan with; both default to the **Create feature model** in Agent Center settings. The provisional name and list description are derived from the brief, and the planning agent sets the final name from the finished plan with `ac feature rename ... --title ...`. The name stays editable from the pencil beside the feature title. Renaming changes `title`, which changes the plan version and makes the current approval stale.

Global options: `--root <path>`, `--json`, `--help`, `--version`. The root may also be set with `AC_ROOT`. Without either, the CLI walks up to the nearest directory containing `features/` or an `integrations/agent-center` directory. The project's `agent-center.config.ts` is discovered inside that root and may set a different `features.path`.

Human output is the default. `--json` uses stable envelopes. Errors return:

```json
{ "error": { "code": "E_TASK_NOT_READY", "message": "...", "details": {} } }
```

Exit codes: `1` internal, `2` usage, `3` not found, `4` validation/approval, `5` conflict or invalid lifecycle transition, `6` stale revision, `7` repository boundary.

### Human approval

A human must review and approve the plan and current rubric versions:

```bash
npm run ac -- feature approve user-onboarding \
  --by "Your Name" --confirm-human \
  --confirm-problem --confirm-users --confirm-outcome --confirm-worth-building \
  --acknowledge AS-01 \
  --note "Reviewed problem, users, outcome, evidence, assumptions, criteria, rubrics, and evaluations."
```

Agents must not run this on the human's behalf. The UI provides the same gate in the Summary tab. Plan approval also records approvals for the current rubric versions; individual rubrics can be approved in the Rubrics tab or with `ac rubric approve`.

Approval is tied to a computed `planVersion`. Any planning change invalidates it. Rubric approval is tied to the rubric version and content hash; changing approved criteria requires a new version and approval.

### Decision drafts

Agents and humans propose decisions as drafts. A draft is stored in the feature's `state.json` and does not change the plan version, so proposing cannot invalidate the approval it depends on.

```bash
cat draft.json | npm run ac -- decision propose agent-center --input - --agent Planner --json
npm run ac -- decision supersede agent-center --from D-02 --input - --agent Planner --json
npm run ac -- decision drafts agent-center --json
npm run ac -- decision accept agent-center --draft D-03 --by "Your Name" --confirm-human --approve
npm run ac -- decision reject agent-center --draft D-03 --by "Your Name" --confirm-human
```

`accept` writes the decision into the authored plan, validates it, restores the previous source on failure, and reports the changed sections. `--approve` also records the human decision approval in the same step; without it the decision stays proposed. `withdraw` only removes the author's own draft. Questions follow the same split: agents use `ac question open` and `ac question propose-answer`, and a human resolves with `ac question answer ... --confirm-human`.

The UI's human reviewer fields default to the local git identity. The server reads `github.user`, a non-spaced `user.name`, or the email local part in that order, and exposes it at `GET /api/identity`. It is only a default; the human still reviews and confirms the action.

### Task lifecycle

```text
todo → ready → in_progress → implemented → in_review → verified
                         ↘ blocked
                         ↘ changes_required
```

`ready` is derived from dependency state and approval. The stored transitions are validated by the core. Coding completion never implies verification.

```bash
# Claim atomically
npm run ac -- task claim T-02 --feature user-onboarding --agent codex

# Report a blocker
npm run ac -- task block T-02 --feature user-onboarding --agent codex --reason "Figma asset unavailable"

# Release or recover
npm run ac -- task release T-02 --feature user-onboarding --agent codex --session <session>
npm run ac -- task recover user-onboarding --older-than-minutes 60 --agent codex

# Implementation handoff
npm run ac -- task complete T-02 --feature user-onboarding --agent codex --session <session> --note "..."

# Review
npm run ac -- task start-review T-02 --feature user-onboarding --by reviewer
npm run ac -- task rework T-02 --feature user-onboarding --by reviewer --reason "AC-02 fails"
npm run ac -- task verify T-02 --feature user-onboarding --by reviewer
```

Claims use an exclusive per-feature lock, a claim session, and optional `--expected-revision`. Completion and verification compare the git diff since the claim revision against the task's writable files; changes outside that scope are rejected with `E_TASK_SCOPE_VIOLATION`. The implementer cannot verify their own task. Verification requires passing latest results for applicable evaluations.

High-risk tasks—those touching auth, permissions, payments, migrations, secrets, deployment, or similar sensitive paths—require at least two applicable evaluations and model inversion. Pass the implementation model at claim time and a different reviewer model at verification:

```bash
npm run ac -- task claim T-01 --feature user-onboarding --agent codex --model claude-sonnet
npm run ac -- task verify T-01 --feature user-onboarding --by reviewer --model gpt-5
```

The Tasks tab shows the derived risk level, reasons, required evaluations, and model-inversion requirement.

### Task Context Packages

`ac context` returns deterministic, validated context: feature identity, plan version, task description, dependencies and blockers, full acceptance criteria, requirements, screens and Figma references, planned files, approved decisions, applicable rubric criteria, evaluations, product problem/outcome/user needs, assumptions, constraints, and a computed **stop policy**. It deliberately does not dump the full feature.

The stop policy makes the execution contract explicit:

- maximum implementation attempts and attempts already used;
- required evaluation ids and evidence;
- finish conditions, including independent review;
- conditions that should block the task;
- conditions that require a human decision;
- exact `task complete`, `task start-review`, and `task block` commands.

The Tasks tab exposes the same contracts. The agent should follow the contract instead of deciding on its own when the work is “done.”

## Evaluations

Pre-release evaluations answer “does the implementation behave correctly?” Production evaluations answer “did the deployed feature solve the user problem?”.

Record pre-release runs with a JSON input:

```json
{
  "evaluationId": "E-01",
  "result": "pass",
  "evaluatedBy": "review-agent",
  "evidence": [
    {
      "id": "EV-01",
      "type": "screenshot",
      "description": "Resumed step screenshot",
      "path": "evidence/onboarding-resume.png"
    }
  ],
  "findings": [],
  "remediationTaskIds": [],
  "harness": {
    "agent": "codex",
    "provider": "openai",
    "model": "gpt-5-codex",
    "sessionId": "session-123",
    "traceId": "trace-123",
    "attempt": 2,
    "toolCallCount": 18,
    "retryCount": 3,
    "duplicateToolCallCount": 2,
    "latencyMs": 227000,
    "contextTokens": 84000,
    "stopReason": "finish"
  }
}
```

```bash
npm run ac -- eval record user-onboarding --input run.json --json
```

Passing results are rejected when the evaluation declares required evidence and none is provided, or when the run records error/critical findings. Evaluation history retains the rubric versions used.

`harness` is optional but recommended. It records the agent, provider, model, session, trace, attempt, tool-call count, retries, duplicate calls, latency, context size, and stop reason. This lets reviewers compare harness or model changes instead of treating every result as equivalent.

### Regression cases

Promote a failed, partial, blocked, or inconclusive run into a durable regression case:

```bash
npm run ac -- eval promote user-onboarding <run-id> \
  --by "Your Name" \
  --command "npm run test:feature -- user-onboarding" \
  --title "Lost progress on relaunch" --json
```

The case snapshots the source run, expected behavior, observed result, plan version, rubric versions, findings, evidence, and an executable replay command. Passing and pending runs are rejected, and a run can only produce one case. Cases are stored in `.agent-center/state.json` and shown in the Evals tab.

Run every promoted case in CI with:

```bash
npm run test:regressions
```

The runner executes each case's `replay.command` from the repository root and compares the exit code (`0` by default). A case without a replay command fails the runner, so promotion requires `--command`. The `Check feature regressions` workflow runs this command on pull requests and `main`.

Production runs require observed metrics or evidence:

```bash
npm run ac -- production record user-onboarding --input production-run.json --json
```

If no analytics provider is connected, leave the production evaluation pending or record a manual measurement with evidence. Never claim an outcome without observed data.

## MCP server

The server uses the official MCP TypeScript SDK and the same core. It is stdio-based and does not depend on the Vite server.

Read tools:

```text
feature_list, feature_get, feature_validate, feature_discovery_get, feature_approval_get
task_list, task_get, task_ready, task_context
rubric_list, rubric_get
eval_list, eval_get
decision_list, decision_get, decision_dossier, decision_drafts_list
```

Safe mutations:

```text
task_claim (optional model/provider), task_complete, task_release, task_block, task_unblock
task_start_review, task_rework, task_verify (optional model/provider)
eval_record, eval_promote, production_record
decision_propose, decision_supersede, decision_withdraw
question_open, question_propose_answer
```

Decision proposals are drafts in the feature's `state.json`; they do not change the plan version. The person accepts a draft (`ac decision accept ... --confirm-human`, or the chat buttons), and accepting also approves it unless `--no-approve` is passed. An agent may accept with `--agent-approved` only when the project allows it. Approval mutations are intentionally absent from MCP.

### Autonomy and pending actions

`features.autonomy` in `agent-center.config.ts` decides who approves each kind of item:

```ts
features: {
  autonomy: { plan: 'human', rubrics: 'human', decisions: 'agent', questions: 'human', scope: 'agent', reopen: 'agent', merge: 'human' },
  highRiskPaths: ['^src/core/auth/'],
}
```

Unset kinds use the defaults (scope and reopen: agent; the rest: human). The Approvals card in project settings edits it. Agents decide their kinds with `--by <agent> --agent-approved`; any other kind waits for the person. Everything a feature waits on (plan or rubric approval, decision drafts, proposed answers, scope requests, reopening invalidated work, blocked tasks, the merge) appears in the feature agent chat with buttons: approve, reject, **Let agent decide** (hands that one item to the agent) and **Always let agents decide** (also sets the kind to `agent`). `ac merge <feature-id>` approves and merges an open merge review in one step.

Pass `--feature <feature-id>` (or set `AC_FEATURE_ID`) to scope a server to one feature. Every load then rejects a different feature, so one agent cannot read or write another feature's plan.

```toml
[mcp_servers.agent-center]
command = "npm"
args = [
  "--prefix",
  "/absolute/path/to/repo/integrations/agent-center",
  "run",
  "mcp",
  "--",
  "--root",
  "/absolute/path/to/repo",
  "--feature",
  "agent-center",
]
```

The repository root is fixed at server startup. Tool inputs never accept a root, so a client cannot expand filesystem access.

### Codex configuration

Add to Codex config (use absolute paths):

```toml
[mcp_servers.agent-center]
command = "npm"
args = [
  "--prefix",
  "/absolute/path/to/repo/integrations/agent-center",
  "run",
  "mcp",
  "--",
  "--root",
  "/absolute/path/to/repo",
]
startup_timeout_sec = 20
tool_timeout_sec = 120
```

Alternatively set `AC_ROOT` in the server environment and omit `--root`.

### Agent models

Open **Agent Center → model settings** (the gear in the sidebar, or `#/agents/config`) to manage the models the composer can run. Each model stores its provider, runtime, and authentication method:

- **Codex CLI** runs OpenAI models. The server prefers the Codex CLI bundled with the installed Codex plugin when it exists, because older CLIs reject newer model ids. Set `AC_CODEX_COMMAND` to override it.
- **DeepSeek harness** runs through the installed `dsh` CLI. Set `AC_DSH_COMMAND` to override it.

Authentication is per model: **CLI sign-in** uses the installed tool's existing login, while **API key** stores the key locally and passes it to the CLI under a named environment variable. When no key is saved, the variable already in the Agent Center server environment is used as a fallback. Saved keys are written to `.agent-center/agent-models.json` with mode `0600`, the directory is gitignored, and the browser only receives whether a key exists, never the key itself.

The model list, per-model command overrides, enabled state, and default model live in the same file. Delete the file to restore the built-in defaults. DeepSeek conversations keep their harness session id and transcript in the feature state so they survive a server restart; Codex conversations keep history in Codex, and switching runtimes starts a separate context.

### Feature agents

Each feature can have multiple named agents. Select a feature in Agent Center and use the agent selector under the title to switch conversations. The plus button creates an agent with a name and model; the more button renames it or deletes it. Each agent keeps its own model, Codex thread or DeepSeek session, and transcript, so separate lines of work do not share context.

The active agent is the feature's default agent: task launches use its thread and model, and new conversations start there. Each turn receives a generated briefing (plan version, approval state, decisions, drafts, open questions, and its authority) and runs with `AC_ROOT` pointing at the canonical repository, so Agent Center commands are authoritative even when the agent works in a worktree. `$AC_CLI` is the launcher to use; it resolves the CLI from the canonical root. Claude, Codex, and Antigravity agents run with full file system access; the DeepSeek harness runs in its workspace sandbox with write access added for its own `<features.path>/<id>/` directory. Feature agents also receive `AC_FEATURES_PATH`, `AC_FEATURE_PATH`, and `AC_FEATURE_DIR`, which describe the configured features folder, the feature's relative path, and the canonical feature directory. Task launches require a Codex agent; switch to one when the feature's active agent uses the DeepSeek harness. Existing single-agent state is migrated into `Agent 1` on first read, while the legacy feature-agent fields stay synchronized to the active agent for compatibility.

The model can be changed at any time from the composer. Changing it hands the conversation to the new model: the current transcript is persisted, the previous runtime thread or session is closed, and the new runtime starts from that transcript. If the agent is still responding, or a task run is active, wait for it to finish before changing the model.
Each provider configuration has a default model and a **Show in composer** switch per model. The composer lists only the models that are shown. The **Global default** model and effort are used for new agents and tasks. The separate **Create feature model** card sets the planning model and effort used when creating a feature; the create dialog can override it for one feature.
Adding a model can load the provider's model list. OpenAI and Codex names come from the Codex app-server's `model/list`; DeepSeek names come from the DeepSeek models API. Selecting a discovered model fills the name and model id instead of typing them by hand.
Provider cards also merge in every model returned by the provider API, marked **Available**. Checking **Show in composer** or choosing an available model as the provider default imports it with the provider's runtime, authentication, command and saved API key.
Agent lists and conversations are cached with SWR per feature and agent. Switching back to a previously viewed agent renders its cached conversation immediately while SWR revalidates it in the background; conversations poll every 1.5 seconds while visible and revalidate on focus.

### Agent Center guide

Project conversations also get the `agent-center-guide` server (`src/mcp/guideServer.ts`), so an agent in another project can ask what Agent Center does instead of guessing. Its one tool, `ask_agent_center(question)`, starts a read-only Claude Code agent (`Read`, `Grep`, `Glob`; no MCP servers or hooks) in the Agent Center source the person runs (`AGENT_CENTER_HOME`, the checkout or host snapshot) with the asking project added read-only. The agent answers from the current code and project files, and cites the source files it used. No separate documentation is maintained for it. The answer uses the project's Claude Code model (the default when it is Claude) and can take a minute. Conversations in the Agent Center repository skip the server because they already have the code. Codex approves the tool automatically and allows it 600 seconds.

## HTTP API

Served by the Vite plugin in dev and preview:

```text
GET  /api/health
GET  /api/identity                 # local git reviewer default
GET  /api/features
GET  /api/features/:id
DELETE /api/features/:id            # requires { confirm: true, featureId }
GET  /api/features/:id/architecture
GET  /api/features/:id/tasks/:taskId/context
GET  /api/events                  # SSE refresh stream
POST /api/features                  # create a draft feature and start planning
POST /api/features/:id/title        # rename a feature; changes the plan version
POST /api/features/:id/approve
POST /api/features/:id/rubrics/:rubricId/approve
POST /api/features/:id/decisions/:decisionId/approve
GET  /api/features/:id/approval     # plan approval state and changed sections
POST /api/features/:id/decision-drafts
POST /api/features/:id/decision-drafts/:draftId/accept
POST /api/features/:id/decision-drafts/:draftId/reject
GET  /api/agent-models             # models for the Agent Center composer
POST /api/agent-models             # create a model
POST /api/agent-models/:id         # update a model
DELETE /api/agent-models/:id       # delete a model
POST /api/agent-models/:id/default # set the default model
GET  /api/features/:id/chat-agents # named agents for a feature
POST /api/features/:id/chat-agents # create an agent
POST /api/features/:id/chat-agents/:agentId            # rename
DELETE /api/features/:id/chat-agents/:agentId          # delete
POST /api/features/:id/chat-agents/:agentId/active     # select
GET  /api/features/:id/chat-agents/:agentId/conversation
POST /api/features/:id/chat-agents/:agentId/messages
POST /api/features/:id/chat-agents/:agentId/model
GET  /api/agent-types               # local agent types, built-in first
POST /api/agent-types               # create a custom type
PATCH /api/agent-types/:id          # forward-only edit
DELETE /api/agent-types/:id         # rejected for the built-in type or a referenced type
POST /api/agent-types/:id/archive   # archive or restore
GET  /api/agent-conversations       # local conversations
POST /api/agent-conversations       # start from an active custom type
GET  /api/agent-conversations/:id   # conversation, busy state, runtime error
POST /api/agent-conversations/:id/messages
POST /api/agent-conversations/:id/model   # model and effort, validated before saving
POST /api/agent-conversations/:id/stop
```

Approval routes require `confirmHuman: true`, an approver name, and the explicit review checklist. The UI uses these routes. All filesystem access is server-side, and feature ids are validated before resolving paths.

The server reads from disk on each request, so CLI/MCP mutations and external file changes appear on the next read. It also watches the configured `features.path` and broadcasts SSE invalidation events.

Feature removal is UI-only. The Settings modal opens the destructive confirmation, then sends `confirm: true` with the matching feature id. The server resolves and deletes only `<features.path>/<id>/` inside the configured root; MCP exposes no removal tool.

## Agent types and conversations

Agent Center runs two kinds of conversation:

- **Feature agents** belong to one feature and resolve to the built-in `feature-agent` type (Feature Agent). They keep the generated feature briefing, the `$AC_CLI` decision and approval surface, and their plan scope.
- **Agent conversations** start from a saved custom type in the Agents sidebar and run at the repository root with the normal shell and file tools. Both kinds share one conversation list: feature conversations sit under their features, and agent conversations follow, grouped by type. Selecting a feature opens its agents; selecting an agent conversation opens its chat.

A project's custom types are committed, one file each: `agent-types/<id>.md` beside `agent-center.config.ts`, with the name, description and an optional model and effort in front matter and the prompt as the body. A type whose model you have not connected starts conversations on your default model. Conversations are local and never committed: they live in the project's app data folder (`conversations/<id>.json`). Editing a type is forward-only — a conversation stores the type name, prompt, model, and effort it started with, so an edit only affects conversations created afterward. Archiving a project type deletes its file (Git keeps the history) and its conversations keep working from their snapshot; the built-in Agent Center type can never be edited, archived, or deleted.

The built-in Manager type (`manager`) plans and coordinates delegated work. Only conversations started from it can originate initiatives and handoffs, which are stored in the local database rather than in conversation files. See [Agent handoffs](./agent-handoffs.md) for the domain, the API, the trust boundary, and what is not automated yet.

A type's system prompt is configuration, not a permission boundary. It can guide the agent, but it cannot restrict what the agent reads or writes; there is no per-type tool allowlist or sandbox in this slice. Model and effort changes are validated against the enabled models and their runtimes before they are saved, and an unavailable model keeps the conversation's previous settings.

## UI

- **Features list:** search, lifecycle filter, approval filter, task progress, blockers, latest evaluation.
- **Feature agents:** each feature has named conversations with their own model, thread/session, and history; switch, create, rename, and delete them from the Agent Center header. The active agent is used for task launches.
- **AI models:** the Agent Center model settings page (`#/agents/config`) lists configured models with CLI/API-key readiness, supports adding, editing, deleting, and choosing the default, and stores keys locally with redacted API responses.
- **Feature detail:** breadcrumbs, title, status, plan version, a **Settings** action with guarded removal, and exactly eight tabs:
  1. **Summary** — product discovery (problem, users, needs, outcome, evidence, assumptions, open questions, non-goals, constraints, success metrics), requirements, acceptance criteria, human approval gate, progress, blockers, latest evaluation.
  2. **Flow** — read-only screen and transition graph with ELK layout and inspector.
  3. **Architecture** — planned file graph, actual imports, create/modify/reuse status, planned-versus-actual discrepancies, repository signals.
  4. **Tasks** — read-only dependency graph, readiness, blockers, ownership, parallelizable tasks, file scope, execution table, and expandable execution contracts with finish/block/human conditions and required evidence.
  5. **Rubrics** — criteria, weights, critical flags, evidence requirements, evaluation links, human approval, and version history.
  6. **Evals** — pre-release results, findings, evidence, remediation links, harness/model metadata, regression cases, production metric definitions, and production history.
  7. **Decisions** — context, selected approach, alternatives, trade-offs, rationale, effective status, affected requirements/tasks, and human approval.
  8. **Implement and verify** — verification progress, unverified work queue, and verified task history.

ELK computes graph positions from authoritative feature data. Select a node to inspect its details. The graphs do not store manual positions or annotations.

## Feature lifecycle

Feature status uses six stages:

```text
draft → ready → in_progress → review → completed
```

`draft` does not require plan approval. Every later stage requires the current plan to be approved (by the person, or by an agent where `features.autonomy.plan` is `agent`). The displayed stage is derived from approval and task state, so an approved plan moves a feature from `draft` to `ready` without editing `feature.ts`; `completed` is derived automatically when all tasks are verified and all required approvals are current; legacy `verified` and `completed` definition values remain readable. `blocked` and `changes_required` remain task-level exception states.

Feature-agent branches (`ac/<feature-id>/<agent-id>`) are workspaces, not release units: a feature reaches `main` once, and merging does not delete the branch. `ac branch prune` removes an agent's worktree and branch only for a feature the merge gate already reports merged, and only when the worktree is clean and the branch is fully contained in local `main`; otherwise it reports why it kept them. A pruned agent is recorded as pruned: it runs read-only at the repository root and its workspace is not recreated. `--dry-run` returns the same decision without changing anything. Deleting an agent remains the explicit way to discard its work. Verification merges local `main` into the verification checkout before recording the revision, so the recorded revision already contains `main` and the approved merge can fast-forward.

A merged feature is archived by the merge that ships it: `state.json` records who archived it, when, and why, and the derived status is `archived`. An archived feature is read-only — task transitions, plan and decision edits, quality records, and agent runs all refuse with the archived error; `ac feature unarchive <feature-id> --by <human> --reason <text>` is the only mutation that restores it. Archived features leave the default list and are returned by `GET /api/features?includeArchived=true`; the shared status badge renders them as Archived.

## Validation and tests

The core detects:

- missing problem, users, outcome, success metrics, and blocking questions;
- requirements without user needs;
- duplicate ids, missing references, dependency cycles, file cycles;
- invalid screen transitions;
- missing requirement, acceptance-criterion, and critical evaluation coverage;
- missing reused files, conflicting file ownership, unexpected create files;
- stale plan versions, stale rubric approvals, unapproved decisions;
- invalid task states, unverified dependencies, verification without evidence;
- missing planned files and unplanned dependencies from newly created files;
- repository boundary violations.

Findings have stable codes (`AC100`–`AC241`) and affected entity ids. Blocking errors and advisory warnings are separated.

Run:

```bash
npm run typecheck
npm run test          # node:test unit and integration suites, isolated profile
npm run test:browser  # component tests in Chromium (Vitest)
npm run test:e2e      # desktop end-to-end tests (Playwright, Electron)
```

Every test runs against a temporary database and profile; a test that would
open the installation's database fails instead (see
[Local database](./local-database.md#isolation)).

Current tests cover safe loading, discovery, schema validation, discovery validation, dependency cycles, readiness, task lifecycle and concurrent claims, stale revisions, file-scope enforcement, high-risk model inversion, approvals and stale versions, Task Context Packages and stop policies, harness metadata, regression-case promotion, CLI responses, MCP tools, repository scanning and boundaries, planned-versus-actual comparison, pre-release evaluation recording, production evaluation recording, and UI-read synchronization.

## Design decisions

- **Repository files are the source of truth.** No database was introduced. Definitions are committed TypeScript; execution state is committed JSON guarded by a per-feature lock.
- **One shared core.** UI, CLI, and MCP handlers call the same loading, validation, readiness, approval, and context functions.
- **Static parsing, not execution.** Agent-authored definitions cannot run arbitrary code.
- **Plan versions and content hashes.** Human approval is tied to exact planning content and rubric content.
- **Separate implementation from verification.** Agents mark tasks implemented; review records evaluation evidence and verifies.
- **Scope and risk are enforced.** Completion/verification compare the changed files to the declared writable scope, and high-risk tasks require model inversion and extra evaluation coverage.
- **Regressions are executable.** Promoted failures carry a replay command and run through `npm run test:regressions` in CI.
- **Separate technical verification from product outcomes.** Production evaluations track observed outcomes independently.
- **Thin MCP handlers.** The MCP surface exposes bounded reads and safe task/evaluation mutations, never approval.
- **The agent does not own the stop rule.** The context package computes finish, block, and human-escalation conditions; the evaluator records the actual harness metadata.

## Remaining limitations

- The static loader supports a declarative subset, not arbitrary TypeScript.
- The UI API plugin runs in Vite dev/preview; static hosting alone has no repository access.
- The example feature has no Figma references because no Figma source was provided; descriptions and state are illustrative, not customer evidence.
- The example's seeded approval is demo data. A real human must re-approve it before implementation.
- Production metrics are not measured. The example definitions remain pending until the existing PostHog data is examined.
- Automatic parallel-agent launching/orchestration is intentionally not implemented.
- Backlog.md has been removed. Agent Center is the feature-planning source of truth.
