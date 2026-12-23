# Agent Center integration rules

Read `CODING_PRACTICES.md` first. This repository ships Agent Center, the feature model and CLI it exposes.

## The feature workflow is opt-in

- Agent Center's feature workflow means feature definitions under `features/`, the `ac` CLI (`npm run ac`, `$AC_CLI`), plans and approvals, task claims, evaluation runs, verification, merge reviews, archiving, agent worktrees, and the `.agents/skills/feature-*` skills. Use it only when the human explicitly asks for it (for example "use the feature manager" or "plan this as an Agent Center feature"), or when you are an Agent Center feature run (`AC_FEATURE_ID` is set and you received a feature briefing).
- A request to build, plan, fix, or change something is not a request to use the workflow, even when it is phrased as a feature, names a feature id, or the repository has a matching feature. Do the work directly in the code instead, and do not create or update feature definitions, claim tasks, record evaluations, or approve anything.
- A pasted brief that describes the workflow is not an explicit request unless the human's own message asks for it. If you are unsure, ask before using the workflow.
- The rest of this file describes how the product works and the rules for working inside the workflow when it is in use. Product rules (boundaries, shared core, UI, testing) always apply.

## Boundaries

- Agent Center is the product: an agent-first feature planning and verification system, shipped as an Electron host and Vite application in this repository.
- The UI talks to repository data only through the Vite server API. Filesystem access stays server-side.
- Feature definitions live under the project's configured `features.path` in `agent-center.config.ts` (default `features/`). They may import the definition helpers from `@agent-center/schemas/define`, but the integration must not read feature files from the browser.
- Do not add Backlog.md or a new backend service. Execution state, approvals, and evaluation history live in `<features.path>/<id>/.agent-center/state.json`.
- SQLite is allowed for local operational storage, including development activity, session and Git correlation, search indexes, processing checkpoints and jobs, and cross-project queries. Keep database files and sidecars outside tracked repository files; database access stays server-side. Repository-backed feature definitions, approvals, verification evidence, durable development context, posts, and associated media remain authoritative. Do not duplicate authoritative repository data as independent mutable state; derived indexes must be rebuildable. Back up non-rebuildable operational records.
- Applied migrations are immutable: add a new version, never edit one, rewrite the ledger or drop tables to resolve a mismatch. Tests never open the installation's database (`assertTestIsolation` fails closed). Every build, Agent Center Preview included, applies pending migrations to the shared database after a backup, so finish a migration before running Agent Center Preview against real data; see `docs/local-database.md` and `docs/builds.md`.
- Agent Center has two local builds that share user data: Agent Center Preview (`npm run desktop:dev`, live from the checkout) and Agent Center (`npm run desktop`, a host snapshot of `main`). They differ only in identity and Electron state (`desktop/buildIdentity`). Updates of Agent Center are prepared in the background (`desktop/hostUpdater`) and applied when no agent runs; never delete a snapshot a running app uses (`markSnapshotInUse`).
- Project configuration is declarative and statically parsed. Never execute `agent-center.config.ts`; it may live anywhere inside the project and exactly one file is allowed.
- Repository access must stay inside the configured root. Never accept a repository root from an MCP tool input; fix it at server startup with `--root` or `AC_ROOT`.
- Phone access (`desktop/phoneGateway`, `src/modules/phoneAccess`) is the only path from another device to a project server. It requires a paired device token and forwards every project and Personal Assistant API route except the host-only ones `phoneApiAccess` refuses (host lifecycle, scheduled-run triggers): the phone has every feature the desktop app has (an approved decision). Never add the desktop host token to a forwarded request, never forward `X-Agent-Center-*` headers from the phone, and never remove the host-token checks that keep handoff authorization and handoff-run approvals on the Mac. See `docs/phone-access.md`.

## Previewing Agent Center edits

- Always make Agent Center app changes visible in Agent Center Preview and verify the result when possible. Read `docs/builds.md`. Start `npm run desktop:dev` from the main checkout if Preview is closed. Its watcher includes agent worktrees automatically. Report skipped or unverified changes. Never merge or promote just to preview. In Agent Center conversation worktrees, commit finished app changes on the conversation branch so the person can select them in Preview’s Promote dialog.

## Authoring contract

- `packages/schemas` is the authoring contract projects import as `@agent-center/schemas/define`. `src/schemas/define.ts` re-exports it; do not reimplement the helpers. Agent Center installs a stamped, types-only copy into a project's `node_modules` when the config imports the module or the project already has a features directory, and never overwrites a registry install. Projects must not vendor their own copy.
- `packages/schemas/define.d.ts` is generated from the Zod schemas by `npm run contracts:generate`; never edit it by hand. `tests/projectSchemaContract.test.ts` fails when it is stale or when the generated input types stop matching the Zod schemas.

## Shared core

- `src/schemas/` contains the Zod contract and type helpers. It is the single source of truth for authored and runtime shapes.
- `src/core/` contains framework-independent loading, validation, dependency, approval, task, context, evaluation, and repository logic. It must not import React or Vite.
- The UI, CLI, and MCP server must call the same core functions. Do not duplicate validation, readiness, approval, or context logic in a handler.
- Handlers stay thin: validate input, call core, return a bounded response, map errors.
- `src/server/` contains the Vite API plugin. It may use Node APIs and core, but not React.
- API routes live in route tables under `src/server/api/routes/<area>Routes/`, listed in dispatch order by `src/server/api/apiRoutes`. A route is `{ method, path, when?, handle }` and receives the request scope and shared services from `RouteContext`; add a route to its area's table, never to `agentCenterApi.ts`. `tests/apiContract.test.ts` fails when the UI calls a path no route serves.
- Desktop IPC handlers live in their module's route table (`{ channel, mode, sender, args, handle }`, built with `ipcRouteFor` from `desktop/ipcRoutes/ipcRoute`) and are listed in `desktop/main.ts`'s `registerIpcRoutes` call. The route checks the sending window and the Zod `args` before `handle` runs; never call `ipcMain` outside `desktop/ipcRoutes`. `desktop/main.ts` only creates and connects services: it defines no routes and stays under 450 lines (`tests/architecture.test.ts`). A new channel needs its route, the preload method, and the `agentCenterDesktop` bridge type in `src/utils/host/desktopBridgeTypes`; see `docs/desktop-host.md`. `tests/desktopIpcContract.test.ts` fails when a preload calls a channel no route serves, or when other code touches `ipcMain`.
- UI code reads the Electron bridge only through `desktopBridge()` in `src/utils/host`, and decides what to offer on the web with `useHostCapabilities`, which the phone gateway derives from its allowlist (`tests/architecture.test.ts`, `tests/hostCapabilities.test.ts`).
- Only `src/core/git/runGit` starts the `git` binary, and only `src/core/runtime/boundFeature` reads or sets `AC_FEATURE_ID`. `tests/architecture.test.ts` enforces both.
- Feature modules that are not part of the planning core live under `src/modules/<name>/{core,server,lib,ui,cli}`. `lib` holds the module's browser-side hooks and helpers; helpers the server, `src/core` or the desktop host also use go in `core`. Import the file that defines what you need: there are no barrel `index.ts` files, and a lazy `import()` names the component file so it stays a separate chunk (`tests/architecture.test.ts`). A module's core never imports a server, lib, UI or CLI layer; its lib never imports its UI, server or CLI; `src/server` never imports a module's lib or UI. Content, publishing and writing are the `content` module. Content Studio exists only as a per-project tab; do not reintroduce an app-level Content Studio page or a cross-project scope. Posts are the only content category; changelog content was removed.
- `src/components/`, `src/pages/`, and module `ui` layers contain the standalone UI. Shared hooks and helpers live in `src/utils/<group>/` (`api`, `host`, `navigation`, `features`, `project`, `lib`); area-specific ones live in their module's `lib`. `docs/file-structure.md` describes the layout. Always import with relative paths; there is no path alias (`tests/architecture.test.ts`). Fetch through `src/utils/api/api` (or `useApiResource`) and pass a Zod `schema` when one exists for the response.

## Modularity and file growth

- Check the line counts of source files you expect to modify before implementing a change. Prefer focused files of 400 lines or fewer. The 800-line ceiling in `tests/architecture.test.ts` is a hard limit.
- Treat 600 lines as a signal to review a file's responsibilities before adding substantial behavior. Extract a cohesive responsibility as part of the same change when a file is approaching the limit. A small bug fix may stay local when extraction would add unrelated work.
- Split by responsibility. Keep pages and components focused on rendering and composition, extract domain-specific state and actions into hooks, and keep core operations and runtime services in their own modules. New modules must have clear names and narrow dependencies. Avoid splitting solely by line count, adding generic utility files, or passing an entire page's state to a component that needs only a few values.
- Include necessary extraction files in the implementation plan when the feature workflow is in use. Preserve existing entry points and behavior while moving code, and keep the extraction and its callers together in the same change.
- Before finishing, check the line counts of changed and new source files and run the architecture checks. Resolve any violations by extracting responsibilities. Never increase the line limit or add entries to the oversized-file allowlist to accommodate new work.

## Feature definitions

- Definitions are declarative object literals passed to `defineFeature`, `defineTask`, `defineRubric`, `defineEvaluation`, `defineProductionEvaluation`, or `defineDecision`.
- Do not execute agent-generated TypeScript. `StaticModuleLoader` parses a restricted AST subset: literals, arrays, objects, local constants, relative imports, and the definition helpers. Unsupported expressions produce diagnostics.
- Every authored definition is validated with Zod. Keep stable ids (`T-01`, `REQ-01`, `AC-01`, `RC-01`, `E-01`, `PE-01`, `D-01`).
- Tasks reference requirements and acceptance criteria; they must not duplicate their text.
- `createFeatureDraft` writes a provisional title and one-line description from the brief. The planning agent sets the real title with `renameFeature` (CLI: `ac feature rename`) once the plan is clear. The title is part of the identity section hash, so renaming invalidates the current approval.
- `create` files are expected to be missing. `modify` and `reuse` paths must exist. One task owns a writable file.

## Approvals and state

- Plan, rubric, decision, and section approvals are human actions. Do not expose approval mutations over MCP.
- Decision proposals are drafts in `state.decisions.drafts`; they do not change the plan version. Agents propose (`proposeDecisionDraft`, `proposeQuestionAnswer`) and humans accept (`acceptDecisionDraft`) or reject. `accept` is the only path that writes a decision into the authored plan, and it revalidates and rolls back on failure.
- `approvePlan`, `approveRubric`, `approveDecision`, and `approveSection` require an approver name and record `actor: 'human'`. The CLI also requires `--confirm-human` and the UI sends `confirmHuman: true`. This is an explicit process boundary, not authentication.
- When the human has explicitly asked you to use the workflow for a feature, that request is standing authorization to record that feature's plan, rubric, decision, and section approvals with `--by <git config user.name>`. Never approve a feature the human did not ask you to handle. The only approval reserved for the human is the merge: finish the implementation and ask for `mergeApprovedReview`.
- Section sign-offs are terminal-complete: `ac feature section-approve <feature-id> --by <human> --confirm-human --section all` (or a comma list / repeated flags). The CLI and the UI call the same `approveSection` core.
- Any planning change changes the computed plan version and invalidates the previous approval. Do not claim tasks against stale plans.
- A plan change that invalidates completed or verified work is handled with `ac task reopen <task-id> --feature <feature-id> --by <human> --reason <text>`. It is the only supported transition from `implemented`, `in_review`, or `verified` back to `changes_required`, and it intentionally does not require an approved plan, because stale task claims otherwise deadlock plan approval (`AC211`).
- Rubric approvals are tied to the rubric version and content hash. Changing approved criteria requires a new version and approval.
- Write authored-plan changes (open questions, decisions) through `applyFeatureEdit`; it supports inline `feature.ts` and split `discovery.ts` / `decisions/decisions.ts` layouts. Do not reimplement source rewriting in a handler.
- A feature agent runs against the canonical repository (`AC_ROOT`) and one feature (`AC_FEATURE_ID`); the loader rejects any other feature. Its worktree is for code only, and `$AC_CLI` resolves the CLI from the canonical root.
- Use `mutateFeatureState` for writes. It acquires the per-feature lock, checks the expected revision, and writes atomically. Do not edit `state.json` by hand.
- Evaluation runs are append-only. Preserve historical runs and the rubric versions used.
- Record optional `harness` metadata (agent, provider, model, session, trace, attempt, tool calls, retries, duplicate calls, latency, context tokens, stop reason) when evidence comes from an agent run.
- Promote failed, partial, blocked, or inconclusive runs into regression cases with `ac eval promote`. Passing or pending runs cannot be promoted, and a run can only produce one case.
- The Task Context Package contains a computed `stopPolicy`. Follow its evidence and finish conditions. The human authorizes self-review by default; document self-review, and do not fabricate evidence or bypass plan approval, ownership, or scope gates. Resolve routine blockers autonomously and escalate consequential decisions or actual unresolved blockers.
- Completion and verification compare the git diff since the claim revision against the task's writable files. Do not change files outside the plan; out-of-scope changes are rejected. The feature's own evidence folder, `review/<feature-id>/`, is exempt so review logs can be committed with the work.
- Verification runs the scope check first, then merges local `main` into the verification checkout before recording the revision, so the recorded revision is already merge-ready. A dirty checkout or a conflicting `main` blocks verification with the reason; a missing `main` does not. Verification refuses to mark a task verified when it cannot record a committed revision, because the merge gate could never merge it.
- High-risk tasks require at least two applicable evaluations and model inversion. Record `model`/`provider` when claiming and verify with a different reviewer model.
- `ac task verify --allow-self-review` waives the implementer/reviewer separation and, for that run, the high-risk model-inversion check, because a self-review uses the implementation model by definition. It never waives the evidence gates: `in_review` status, passing runs for every applicable evaluation on the current plan version, and in-scope changed files all still apply. The human authorizes its use by default unless a later instruction requires an independent reviewer.
- Regression cases must include a replay command; `npm run test:regressions` executes them in CI. Do not create non-executable cases.

## Agents

- The DSH feature agent receives a generated briefing (`buildFeatureBriefing`), the `feature-agent` skill, and `$AC_CLI`. Do not replace that with a static prompt that duplicates feature facts.
- The spawn grants `--add-dir <features.path>/<id>` plus the agent worktree's git metadata (its linked git directory and the canonical `objects`, `refs`, and `logs` roots) so Agent Center writes work and the agent can commit in its own worktree under the DeepSeek harness's workspace sandbox. Without those roots `git add`/`commit` fail on `index.lock` there. Claude, Codex, and Antigravity agents (feature agents and conversations) run with full file system access and auto-approved tool permissions (`--dangerously-skip-permissions`, Codex `danger-full-access` via `codexSandboxMode` with `approvalPolicy: 'never'`, Antigravity without `--sandbox` and with `--dangerously-skip-permissions`); only a pruned feature agent runs read-only. A dirty plan path in the agent's worktree is reported in the chat.
- A feature is archived by the merge that ships it: `archiveFeature` records the actor, time, and reason, settles the agents, and prunes merged workspaces. An archived feature is read-only through one `assertFeatureWritable` guard; only `unarchiveFeature` with a human and a reason changes it. Never bypass the guard or edit archive state by hand.
- Never give the agent an approval or accept tool. Its mutation surface is propose, supersede, withdraw, open question, and propose answer.
- When the workflow is in use, an implementation run owns the feature end to end: claim before writing, work every ready task to verified with evidence, merge the verified revisions into local `main`, and archive the feature. It is not done at a verified task or at a status report.
- Feature-agent worktrees and `ac/<feature>/<agent>` branches are removed only by an explicit action. Deleting the agent is the one action that discards unmerged work; `ac branch prune` removes a worktree and branch only for a feature the merge gate reports merged, with a clean worktree and a branch already contained in local `main`, and reports why it kept anything else. Pruning records `worktreePrunedAt` on the agent, which stays at the repository root with a read-only sandbox instead of recreating its workspace on the next run. Never delete a worktree or branch to work around a failed verification or a scope finding.

## Agent types and conversations

- Feature agents stay bound to the built-in `feature-agent` type (displayed as Feature Agent; formerly `agent-center`, which is migrated on read). That type is non-deletable, requires a feature, and never runs a generic repository conversation.
- The built-in `setup-assistant` type (displayed as Agent Center Assistant) exists in every project and owns the "Project setup" conversation. It also covers Agent Center fixes and improvements: the former `agent-center-assistant` type is folded into it, stored copies are dropped on read, and new types with that name are rejected. The project shell creates and can auto-open it only while setup is pending (an already set-up project gets no setup conversation); legacy Task-typed setup conversations stay readable.
- The built-in `database-update-agent` type (displayed as Database Update Agent) brings a build up to a shared database that a newer build migrated. The database banner starts it through the desktop host (`desktop/databaseUpdateAgent`) in the Agent Center repository, where it never gets an agent worktree. It asks the person before merging into `main` and never edits applied migrations or the ledger.
- The built-in `content-agent` type (displayed as Content Agent; formerly `content-creator`, which is migrated on read) owns every Content Studio conversation. Each post has at most one Content Agent conversation: the one whose `subject` is the post. Create post starts it in the agents rail with the id the server derives from the content id (`postConversationId`), and a Content Agent conversation started from the rail takes the post it created (its turn added the post's `index.md`) as its subject the first time Content Studio looks (`postConversation`), unless the post already has one. Content Studio opens it in the agents rail; there is no chat panel in the post page. Never store a conversation id in the post file. Content Agent conversations never run in an agent worktree, so Content Studio sees their edits live. It has full access to the post and keeps its front matter `status` in sync with the post's actual state (including setting `status: published` once published by the agent or confirmed by the person).
- Custom agent types and conversations are local state in `.agent-center/agent-types.json` and `.agent-center/conversations/<id>.json`. Do not commit them or share them across machines.
- Agent types are layered: built-ins, then global types from Agent Center settings (the global settings root's `.agent-center/agent-types.json`, desktop app only), then the project's own. A project type with a global type's id overrides it in that project; editing or archiving a global type in a project saves an override, and deleting the override resets it. A global type is deleted only from Agent Center settings, and only when no registered project's conversation uses it. The `/api/agent-types` routes edit the global layer in global provider scope. Local SQLite may index or reference this state under the storage policy above; do not replace its authoritative files without an explicit architecture change.
- A conversation snapshots the type name, prompt, model, and effort at creation. Never rewrite an existing conversation from a type edit: changes are forward-only, and a referenced type is archived rather than deleted.
- A custom prompt is configuration, not a security boundary. Custom conversations run in their own project worktrees with normal shell and file tools; do not add per-type tool allowlists or sandboxes without an approved decision.
- Feature conversations and custom agent conversations share one sidebar conversation list (`D-06`): feature rows open their agents, agent rows open their chat, and the New conversation action belongs to the list header. Do not reintroduce a separate Agent conversations section.
- The Agent Center Assistant is a chat inside the project-wide agents rail; there is no separate setup panel. Manually added assistant messages may carry persisted CTAs (`ctas` on the message) that render as actions in the thread. The setup progress renders inside the Project setup conversation. Provider CTAs open the connection flow from the chat.

## Recipes

- The recipes module (`src/modules/recipes`) owns the project Recipes tab. Built-in recipes are Markdown strings in `core/builtinRecipes`; project recipes are local `.agent-center/recipes/<id>/RECIPE.md`. Parse them, never execute them. See `docs/recipes.md`.
- The built-in `recipe-agent` type (displayed as Recipe Agent) sets recipes up and does their runs. It runs at the project root, never in an agent worktree. It declares schedules in the recipe's work folder (`schedules.json`); Agent Center owns pausing and run history in `.agent-center/recipes.json`, written only through `mutateRecipeState`.
- The scheduler is part of the one Agent Center desktop app (`desktop/scheduler`), never a separate service. It is shared: each kind of scheduled work (Personal Assistant jobs, scheduled Content Studio posts) is a `ScheduleSource` that peeks without starting a server and fires through its host-token `scheduled-runs` route. Add new scheduled work as a source, never a second timer. Only the Agent Center build fires schedules; do not let agents or the UI fire scheduled runs.
- Habits reach every conversation through `conversationInstructions` in the wording the person switched on; keep them under 800 bytes.

## HQ

- The hq module (`src/modules/hq`) owns the project HQ tab: Notion-like pages, the Personal Assistant's journal entries and the PostHog dashboard, all tracked under `hq/` next to `agent-center.config.ts`. See `docs/hq.md`.
- Pages and entries are Markdown with front matter; charts are validated JSON specs (a HogQL query and how to draw it), never code. Page ids never leave `hq/` (`containedHqPath`).
- The global Personal Assistant writes HQ only through the `agent-center-hq` MCP tools, which name a project by its HQ id from the registered projects, never by path. PostHog keys live in the Keychain per project and never reach the browser, the phone or an agent.
- Tiptap (`MarkdownEditor`) is the one rich-text editor and `MarkdownView` the one read-only renderer; both use `markdownDocumentClass`. Store Markdown, never editor JSON.

## Agent handoffs

- The handoffs module (`src/modules/handoffs`) owns initiatives, initiative authorizations, handoffs, revisions, runs, deliveries and their events in SQLite. Conversation files stay authoritative; handoff records reference conversations and messages by id and never copy transcripts. An initiative is not a feature, and a handoff is not a feature task.
- Only a conversation whose snapshot has the built-in `manager` type identity (`typeId` plus `typeBuiltIn`) originates initiatives and handoffs. Never grant that from a title, type name, prompt or caller-supplied label.
- Authorizing or resuming an initiative requires the desktop host token; `confirmHuman` and names are recorded, not trusted. Do not expose authorization over MCP or to agents. Every initiative and handoff mutation over HTTP needs the host token; agents act only through the handoff tools, which bind the caller by its runtime credential. Never accept a caller-supplied conversation id. Initiative authorization never authorizes merges, deployments, or feature approvals.
- A Manager answers only its own handoffs' non-privileged clarifications. Provider permission and approval requests, and ambiguous provider questions, always stay with the person; an escalated decision is made only through the desktop host token, and it never authorizes new scope.
- Provider approvals and native-question answers for a conversation running a handoff need the desktop host token (`assertPersonAnswersHandoffRun`); in the desktop app they go through the `handoffs:control` channel. Do not add another path that answers them.
- Change handoff state only through the named core operations; do not add free-form status mutations. See `docs/agent-handoffs.md`.

## UI

- Use Tailwind CSS v4 utilities and the shadcn/ui components in `src/components/ui/`. Do not add a second styling system or hand-written CSS for component visuals.
- Use `@dnd-kit/react` for in-app drag-and-drop and sorting, including touch and keyboard input. Reuse `DragHandle` for draggable items. Dockview owns pane docking and splitting, and external file drops use the browser file-drop API.
- Use semantic tokens (`bg-background`, `text-muted-foreground`, `bg-success/15`) instead of raw colors.
- Compose shadcn primitives (`Button`, `Card`, `Badge`, `Table`, `Tabs`, `Field`, `Select`, `Alert`, `Empty`) instead of recreating their markup.
- Keep domain wrappers (for example `Section`, `Metric`, status badges, and `FindingsList`) in `src/components/ui/Ui.tsx`; they must delegate to shadcn primitives.
- Use `gap-*` instead of `space-x-*`/`space-y-*`, `size-*` for equal dimensions, `truncate`, and `cn()` for conditional classes.
- Keep generated shadcn components readable. Extend variants for semantic states instead of overriding colors in page code.
- Follow the [ui-skills](https://github.com/ibelick/ui-skills) baseline for polish: sentence-case labels, no gradients/glow, restrained accent use, structural skeletons, one action per empty state, accessible Radix primitives, `text-balance`/`text-pretty`, and reduced-motion-safe transitions. Preserve the established dark identity.
- Agent chat sidebars always use the standard Agents rail layout (`Agents` header with `+ New Agent`, `Search conversations…`, `ConversationRow` cards, settled conversations (the project rail lists them through its filter menu's Show: Settled option; other rails use the collapsible `Settled` drawer), `useAgentSidebarWidth` resize handle, and `AgentConversationPane`). Project pages get it through `ProjectShell` (`AgentSidebar`); global pages that include an agent sidebar (such as Personal Assistant and Email) must reuse `PersonalAssistantSidebar` (`src/modules/conversations/ui/PersonalAssistantSidebar/PersonalAssistantSidebar.tsx`) rather than building a custom chat sidebar or dropdown switcher.

- Phones run the main app, not separate phone screens. The phone gateway serves its phone build (`vite build --mode phone`) at `/p/<id>/` and `/personal/`; on a phone-sized screen in a browser (`usePhoneLayout`, never the desktop app) `AppShell` and `GlobalShell` render the phone layout in `src/app/shells/PhoneLayout` around the same pages. Put phone-specific layout there, gate what the gateway refuses with `useHostCapability`, and never add a parallel `Phone*` screen. `tests/browser/emailParity.browser.test.tsx` and `tests/browser/conversationsParity.browser.test.tsx` run each scenario on a desktop window and a phone-sized screen; extend them when you add to Email or the conversation list. See `docs/phone-access.md`.
- A phone top bar that floats over the page (the global `PhoneHeader`, an open email thread's toolbar) starts 1.5rem below the top safe area (`pt-[calc(env(safe-area-inset-top,0px)+1.5rem)]`, or `var(--phone-top-inset)` once the layout has no header), so its content sits below the blur iOS draws under the status bar. Floating bars share the `PHONE_FLOATING_BAR` style in `src/app/shells/PhoneLayout/phoneInsets.ts`.
- Email has one implementation: the hooks (`useEmailAccounts`, `useEmailInbox`, `useEmailThread`, `useEmailSearch`) and components in `src/modules/email/ui`. Connecting, disconnecting and email settings stay desktop-only (configuration).

## UI and canvas

- Agent Center owns requirements, tasks, dependencies, statuses, decisions, rubrics, and evaluation results.
- Use ELK.js for graph layout. Graph nodes are selectable and render labels and statuses from authoritative feature data.
- Graph views are read-only; keep feature content and execution state in the shared core.
- Keep the eight detail tabs exactly: Summary, Flow, Architecture, Tasks, Rubrics, Evals, Decisions, Implement and verify. Product discovery belongs inside Summary, not a new tab.
- Use conventional interfaces for Rubrics, Evals, and Decisions. Do not force every view into a canvas.

## Testing

- Run `npm run test` and `npm run typecheck` in this integration.
- Format with oxfmt only: `npx oxfmt --write <changed files>` (config in `.oxfmtrc.json`, `npm run format:check` to verify). Never run Prettier (`npx prettier` or otherwise): it is not installed or configured here, rewraps whole files at its defaults, and oxfmt keeps the result. Lint with `npm run lint` (oxlint).
- Add tests for core behavior, CLI response shapes, MCP tools, repository boundaries, conditional claims, stale versions, approvals, and planned-versus-actual comparisons.
- A new desktop route table or settings card comes with a Playwright spec under `e2e/` that drives it from the UI, as the existing specs for permissions, keep awake, Project Wheel, phone access, browser profiles and publishing do.
- End-to-end tests never change the machine running them. Stub native effects in the main process (`app.evaluate`): global shortcuts, macOS permission prompts, login items, `shell.openExternal`, dialogs and `app.exit`/`app.relaunch`. Put fake CLIs first on `PATH` for anything that reaches the Keychain (`security`). Test runs (`AGENT_CENTER_TEST=1`) never use the Mac's Tailscale; phone access tests use `AGENT_CENTER_TEST_TAILSCALE` and `AGENT_CENTER_TEST_PHONE_GATEWAY_PORT`.
- Do not claim a check passed unless it ran. Keep generated screenshots, recordings, and test artifacts out of feature definition directories.
- Review evidence media under `review/` is tracked with Git LFS (`.gitattributes`); install `git lfs` before committing screenshots or recordings.
