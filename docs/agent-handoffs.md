# Agent handoffs

A Manager conversation plans work with you, gets your authorization for an
initiative, and delegates implementation to other conversations. Agent Center
dispatches each handoff, delivers its instructions, collects a structured
report, and brings the report back to the Manager as a new turn. You authorize
and control the work from the Manager conversation.

**What works now:** the built-in Manager type; initiatives, scope versions,
authorizations, handoffs, revisions, assignments, runs, deliveries, reports, and
their history in SQLite; agent tools bound to the calling conversation;
automatic assignment and durable dispatch; report routing and Manager
continuation; pause, resume, revoke, and cancel from an authorization card in
the Manager conversation or the Handoffs panel (desktop app); recovery after a
runtime restart; provenance and compact cards on every message Agent Center
delivers between conversations; and the Handoffs workspace panel, which
follows every Manager's work live.

**What does not exist yet:** cost and token budgets, a cross-project view,
and autonomous merging or deployment (which no authorization covers).

## The Manager agent type

`manager` (Manager) is a built-in type: "Plan, delegate, coordinate, and review
implementations." Start it from New Agent like any other type. Each conversation
keeps its own objective, model, effort, and history, and any number of Managers
can run at once. Each one sees and controls only its own initiatives.

Only a conversation started from the built-in type can originate initiatives and
handoffs. At creation a conversation from any built-in type stores
`typeBuiltIn: true` next to its `typeId`, and the handoff domain checks both
(`isManagerConversation`). A title, type name, prompt, or a custom type called
"Manager" never grants the capability. If a project already stored a custom type
with the id `manager`, it is kept under the id `custom-manager` with its name and
prompt intact. Conversations created from it keep `typeId: manager`, have no
built-in marker, and are not Managers. The sidebar lists them under the
relocated custom type (or a legacy group with their snapshot name), never under
the built-in Manager. That is presentation only: their snapshots are not
rewritten.

An archived Manager cannot create, revise, or dispatch anything. Archiving or
deleting it pauses its executable initiatives and revokes its tool credential.
Unarchiving does not resume them; you resume each one from the card.

### Prompt and runtime guidance

`buildManagerAgentPrompt` (`src/core/agents/managerAgentPrompt`) describes how a
Manager works and defers tool availability to a runtime capabilities section.
Conversations snapshot their prompt, so the capabilities cannot live in it.
Instead, every turn appends guidance for the tools that turn actually has
(`resolveHandoffCapability`): the Manager tools, "tools unavailable" when the
runtime cannot serve them, or "archived". Resumed Codex threads get the same
guidance prefixed to the message, because the thread keeps its first
instructions. Existing Manager conversations from Phase 1 therefore pick up the
tools without being rewritten. The prompt is not a security boundary: the
Manager has the normal shell and file tools.

## Domain

The domain lives in the `handoffs` module (`src/modules/handoffs/{core,server}`).
Its contracts are in `src/schemas/handoff.schema.ts` and
`src/schemas/handoffTools.schema.ts`. The UI, the API, the coordinator, and the
agent tools call the same core operations.

- An **initiative** belongs to one project and one Manager conversation. It has a
  title, an objective, and a list of immutable **scope versions**. Each version
  holds the scope, requirements, constraints, acceptance criteria, exclusions,
  and execution limits.
- An **authorization** approves one exact scope version and copies its limits.
  At most one authorization is active per initiative. A new scope version is
  never covered by an earlier authorization.
- A **handoff** belongs to one initiative. It can relate to an earlier handoff
  (`relatedHandoffId`) so the work continues in the same conversation.
- A **revision** holds the complete instructions and the scope version it was
  written under. Revisions are append only and freeze when first dispatched.
- An **assignment** records which conversation a handoff goes to.
- A **run** is one execution attempt of one revision.
- A **report** is the implementation agent's structured account of one run
  (`handoff_reports`, one per run, immutable).
- A **delivery** records one logical message between the Manager and an
  implementation conversation, with a unique idempotency key.
- **Events** form an append-only history, written in the same transaction as
  each state change.

### Lifecycles

Initiative: `draft → awaiting_authorization → authorized → active`, with
`awaiting_decision` and `paused` side states, ending in `completed`, `failed`,
or `cancelled`. Revoking the authorization, or changing the scope, sends it back
to `awaiting_authorization`.

Handoff: `draft | ready → queued → implementing → awaiting_review → accepted`,
plus `clarification_required`, `changes_requested`, `failed`, and `cancelled`.
`queued` with no active run is the durable dispatch request. `accepted` and
`cancelled` are final. Accepting a handoff never merges, deploys, or approves a
feature plan.

Run: `reserved → running → completed | failed | interrupted`, or
`reserved → cancelled` when the reservation is released.

## The loop

1. **Plan.** The Manager creates an initiative (`initiative_create`) and asks for
   authorization (`initiative_request_authorization`). The card above the
   composer shows the title, objective, scope, and limits.
2. **Authorize.** You press Authorize. The desktop host shows a native
   confirmation and records your OS user name. Nothing runs before this.
3. **Delegate.** The Manager writes handoffs (`handoff_create`) and dispatches
   them (`handoff_dispatch`). Dispatch validates the request, moves the handoff
   to `queued`, and returns at once; the Manager ends its turn instead of
   polling.
4. **Assign.** The coordinator picks a destination deterministically
   (`planHandoffAssignment`), in this order: the handoff's current destination;
   the conversation that ran its previous revision; the conversation of the
   related handoff; otherwise a new Task conversation with the Task defaults.
   `newConversation: true` skips continuity. A preferred conversation that is
   busy with another handoff makes this one wait instead of starting a parallel
   conversation. New conversations get a stable id derived from the handoff and
   its assignment count, so a retry after a crash finds the one it made.
5. **Dispatch.** Under the destination's conversation lock, the coordinator
   re-checks authorization and eligibility, reserves the run, records the
   instruction delivery, and starts a turn with the instructions. A conversation
   that is answering someone else keeps its turn; the handoff waits.
6. **Report.** The implementation agent calls `handoff_submit_report` once.
   If the turn ends without a report, Agent Center asks once
   (`report_request`); if it still has none, the run fails with "ended without a
   report".
7. **Return.** The outcome goes back to the Manager as a new turn: the report,
   plus evidence Agent Center recorded itself (how the turn ended, the runtime
   error, the files the runtime saw change). Agent-reported content and runtime
   evidence are labeled separately. If the initiative is no longer executable,
   the Manager is archived, or its runtime cannot run, the outcome is kept as a
   message without starting a turn.
8. **Review.** The Manager accepts the handoff or requests changes
   (`handoff_review`, with an optional structured assessment), writes a new
   revision (`handoff_revise`), and dispatches again. The new run goes to the
   same conversation and its instructions include the previous report, the
   feedback, and the review's deficiencies, required corrections and
   verification gaps.

### Clarifications

A routine question from an implementation agent goes to its Manager, not to
you. The Manager answers it from the authorized scope, or escalates it to you
when it is consequential. The answer resumes the **same run**: no new attempt,
revision, or authorization is used.

1. **Ask.** The implementation agent calls `handoff_request_clarification`
   (question, optional options and context) and ends its turn. A DeepSeek (DSH)
   provider question (`AskUserQuestion`: one question, single choice) is routed
   the same way (`routeRuntimeQuestion`). Anything ambiguous (several
   questions, multi-select) and every **permission or approval request** stays
   with you in the implementation conversation, as before. A Manager never
   answers a privileged approval.
2. **Route.** The coordinator delivers the question to the originating Manager
   as a turn (`clarification_request`, stage `question`), with the handoff,
   revision, authorized scope version and a bounded evidence summary. A busy
   Manager makes it wait. An archived or unavailable Manager is not replaced:
   the handoff is flagged for your attention.
3. **Answer** (`handoff_clarification_respond`), or **escalate**
   (`handoff_clarification_escalate`: reason, recommendation, alternatives,
   trade-offs, whether a choice expands scope). An escalation shows a
   **decision card** above the Manager composer. You decide through the
   `handoffs:control` IPC (native confirmation, host token, OS user name).
   The decision goes back to the Manager as a turn (stage `decision`), and the
   Manager answers the agent from it. A decision never authorizes new scope: a
   choice that expands scope needs a new scope version and authorization, and
   the decision reminder is re-sent at the new scope version.
4. **Deliver.** Once the implementation runtime and its workspace are free,
   Agent Center delivers the answer to the exact run: a continuation turn
   marked `clarification_response` ("The Manager conversation wrote this
   answer; the user did not type it."), or, for a DSH runtime question, the
   pending question's answer file, written exclusively, so only one answer can
   win.

**States.** `awaiting_manager` → `answered` → `resolved`; `awaiting_manager` →
`awaiting_user` (escalated) → `awaiting_manager` (decided) → `answered`. Open
clarifications end `cancelled` (the run ended), `expired` (the runtime question
stopped waiting, for example because you answered it first) or `failed`
(delivery failed; the handoff is flagged). Every change is a conditional update
in one transaction, so a stale or second answer is rejected.

**Attention.** A question waiting on the Manager, or an answer waiting for
delivery, is waiting, not attention. An escalated decision counts once, as a
decision. A failure, limit or unavailable Manager raises `attention_reason`.
A **provider permission** is always its own attention entry, whatever else
the run waits on: the coordinator mirrors a pending approval onto the active
run (`handoff_runs.permission_requested_at`, events `permission_requested` and
`permission_resolved`), and attention reads it from there. A permission and an
escalated decision on the same handoff count as two actions; a permission and
the generic "waiting in its conversation" entry describe the same interaction
and count once. The permission clears when you answer it or when the turn that
asked for it ends.

**Shared checkout.** A DSH provider question is routed to the Manager only
when the Manager and the implementation run in different workspaces. In a
shared checkout the implementation's turn is still live while it waits, and a
live turn may have background commands or parallel tools writing, so the
Manager could not run beside it; the question stays with you in the
implementation conversation instead (attention `clarification`). Questions
asked through `handoff_request_clarification` end the turn first, so they
reach the Manager in either layout.

**Limits.** At most 5 clarifications and 2 escalations per run; reaching the
limit flags the handoff and records `execution_limit_reached`. Asking an
already-answered question again returns the earlier answer instead of a new
clarification. A Manager cannot raise these limits.

**Pause, revoke, cancel.** Pause keeps a recorded answer and delivers it only
after resume. Revoke and cancel end the run, which cancels its open
clarification in the same transaction; a late answer is refused and nothing
restarts the run.

**Escalation scope.** An escalation waits at the handoff, not the initiative:
it does not move the initiative to `awaiting_decision`, so other handoffs keep
running.

### Notices and provenance

Messages Agent Center delivers carry a `handoff` marker (`instructions`,
`report_request`, `report`, `failure`, `notices`, `clarification_request`,
`clarification_response`). The thread shows where each
came from and links to the other conversation, so a delivered message never
reads as something you typed. Lifecycle changes (authorized, paused, revoked,
destination assigned, run started, clarification requested, attention
required, interrupted, and so on) appear as compact notices in an idle Manager
thread. Notices are written only while the Manager is idle and under its lock,
so they never race a running turn.

Each delivered message also shows a compact card built from the shared handoff
record, next to what the message recorded at the time:

- **Instructions** (implementation thread): the handoff title, the revision
  this message assigned, the handoff's current status ("Now: …", with the
  current revision when it moved on), and the initiative.
- **Report or failure** (Manager thread): the structured report for that run,
  labelled as reported by the agent and not verified by Agent Center. The full
  delivered text, which is the Manager's model context, is collapsed under it
  so the thread does not show the report twice.
- **Notices**: each handoff the notice is about, with its current status.
- **Clarification** (both threads): the question or answer, who wrote it, and
  its current state. The full message delivered to the Manager is collapsed.

The Handoffs panel's Exchange lists each run's clarifications (question,
escalation, your decision, the Manager's answer) and structured reviews; Live
Output shows the clarification state and marks the answer turn as the same
attempt continuing.

### Evidence and reviews

Each report reaches the Manager with a bounded evidence summary
(`summarizeRunEvidence`), and `handoff_get_evidence` (read-only) returns it on
demand. Three sources stay apart: `agent_reported` (the report),
`runtime_observed` (commands, exit codes, tool failures, runtime errors
Agent Center recorded), and `repository_derived` (the recorded commit range or
turn diff). A reported test whose recorded command disagrees is marked as a
contradiction; evidence that does not exist is listed as missing, never read as
success. Evidence text is data: it never changes scope or authorizes anything.

`handoff_review` may carry `runId`, per-criterion assessments (`met`,
`not_met`, `unverified`, with evidence and source), `deficiencies`,
`verificationGaps` and `requiredCorrections`. Accepting with a criterion
`not_met` is refused; requesting changes needs feedback. Reviews are an
append-only history (`handoff_reviews`).

In the desktop app, "View handoff" or "View exchange" opens the handoff in the
Handoffs panel.

## The Handoffs panel

A workspace panel (`handoffs`, "Handoffs", `mod+7`) in the desktop dock. It
reads the same records the coordinator writes and offers only exceptional
interventions; routine coordination stays with the Manager.

- **Scopes.** _Current Agent_ shows the open Manager's initiatives, or for an
  implementation conversation the handoffs assigned to it. _Current Project_
  shows every Manager in the project. The panel starts in _Current Agent_ when
  the open conversation is a Manager or an implementation, otherwise in
  _Current Project_; an explicit choice is kept.
- **Grouping.** Manager → initiative → handoff. Groups that need attention come
  first; within an initiative, handoffs are ordered attention, implementing,
  queued, in review, draft, accepted, then the rest. Initiatives page by cursor
  ("Load older initiatives").
- **Filters and counts.** All, Active (implementing, clarification required,
  awaiting review, changes requested), Queued (ready, queued), Needs attention,
  and Completed (accepted, failed, cancelled; failure stays distinct from
  success). The server applies the filters and counts the summary over every
  record in scope, not over the loaded page.
- **Attention** is classified once, in `handoffAttention`
  (`src/modules/handoffs/core/handoffAttention`), and the same lists drive the
  item badges, the attention filter's SQL, and the counts:
  - initiative: awaiting authorization, awaiting decision (counted once, on the
    initiative);
  - handoff: an intervention flag (`attention_reason`), clarification
    required, or failed.
    A closed initiative's handoffs and accepted or cancelled handoffs never need
    attention. The workspace tab shows the project's attention count; clicking it
    opens the panel filtered to attention.
- **Waiting.** A queued handoff says why it is not running: the concurrency
  limit, a busy or uncertain implementation conversation, the shared checkout,
  or a paused initiative. The coordinator records a `dispatch_waiting` event
  only when the reason changes.
- **Detail.** Back returns to the list. The header shows status, revision, the
  Manager and implementation conversations (deleted ones are named, not
  linked; archived ones are marked), the attention or waiting reason, the
  initiative with its controls, and shared **Revision** and **Execution attempt**
  selectors. Selecting a historical revision or attempt stays pinned across new
  activity until you click **Return to current**. Three tabs share this
  execution context:
  - _Exchange_: every revision, newest first, with the Manager's immutable
    instructions, delivery provenance and retries, report-recovery notices,
    clarifications, failures, structured implementation reports (separated from
    Manager review feedback), quick jumps to each attempt's Output and
    Artifacts, and the collapsible lifecycle history with who acted (you, an
    agent, or Agent Center).
  - _Live Output_: execution-attempt-specific inspection for both active and
    historical runs. Active runs stream progress, recorded agent plans (reusing
    `AgentPlanCard`), tool calls and terminal command outputs (reusing
    `ConversationActivity`), and live pending questions or permission requests
    (reusing `AgentQuestionCard` and `AgentApprovalCard` over the existing
    authoritative endpoints). Historical runs display exact attributed turns
    from the implementation conversation (excluding unrelated manual turns or
    other runs in a reused conversation) plus bounded activity snapshots
    captured at settlement, or an honest unavailable/partial notice when
    evidence is missing.
  - _Artifacts_: execution-attributed evidence with explicit provenance badges
    (`Agent-reported`, `Runtime-observed`, `Repository-derived`,
    `User-provided`). Deduplicates file changes, lazy-loads per-file Git diffs
    via `PatchDiffView` (distinguishing commit-range `base..head` and
    turn-recorded diffs from explicitly labeled current-worktree diffs),
    correlates reported test commands with recorded process exit codes without
    claiming independent verification, previews validated screenshots and
    attachments (`ChatImage` / `ChatAttachment`), and opens validated preview
    URLs in the existing Browser panel (`openWorkspaceBrowser`). Untrusted
    report paths are validated against workspace boundaries, symlinks, and
    unsafe URL schemes; active content (such as HTML/SVG/JS) is never rendered
    inline.
- **Initiative controls** are the same component as the Manager's card and use
  the same `handoffs:control` IPC with native confirmations. They appear
  inline when the initiative needs a decision and on request otherwise.
- **State.** Scope, filter, collapsed groups, the selected handoff, and the
  tab are kept per project in local storage. A selected handoff that no longer
  exists returns to the list with a notice.
- Outside the desktop app there is no dock, so the panel and its "View"
  buttons are absent; the cards still show the current state.

## Agent tools

Agent tools are an MCP stdio server (`agent-center-handoffs`,
`src/mcp/handoffServer.ts`) that Agent Center adds to a conversation's runtime.

- **Manager:** `initiative_create`, `initiative_get`, `initiative_list`,
  `initiative_revise_scope`, `initiative_request_authorization`,
  `initiative_request_decision`, `initiative_complete`, `handoff_create`,
  `handoff_get`, `handoff_list`, `handoff_revise`, `handoff_dispatch`,
  `handoff_review`, `handoff_get_evidence`, `handoff_clarification_list`,
  `handoff_clarification_get`, `handoff_clarification_respond`,
  `handoff_clarification_escalate`.
- **Implementation:** `handoff_get_assignment`, `handoff_submit_report`,
  `handoff_request_clarification`. A Task
  or custom-type conversation gets these once it has been assigned a handoff.

No tool takes a caller identity, a conversation to act as, a repository root, or
a human approval. There is no tool to authorize, resume, decide an escalation,
merge, or deploy.

### Caller identity

The runtime supervisor issues each eligible conversation a random credential per
role. It keeps only the hash in memory and writes the credential to a `0600`
file in its private directory. The MCP server gets the file path and the local
socket path through its environment (never argv), reads the credential per
call, and sends it with each request over the socket (`h.sock`). The supervisor
maps the credential to the conversation and role, and every tool checks
ownership: a Manager sees only its own initiatives and handoffs, and an
implementation conversation sees only its own run. Credentials never appear in
transcripts, logs, or tool results. They are revoked when the conversation is
archived or deleted and cleared when the supervisor stops.

**Threat model.** This binds tool calls to the conversation the runtime started.
It is not a boundary against a deliberate process running as the same OS user,
which can read the supervisor's files. Agents have shell access, so the human
actions do not rely on it: they need the desktop host token.

### Providers

The handoff server is passed to every runtime the conversation runner drives:
Claude Code (`--mcp-config`; the warm process pool restarts when the server set
changes), Codex (app server restart when the capability key changes),
DeepSeek (DSH), and Antigravity. Feature agents are unaffected and get no
handoff tools.

Antigravity (`agy acp`) asks permission before every MCP tool call. The client
allows calls to the handoff server's own tools once, without asking
(`isAgentCenterHandoffTool`), and only when that server is in the session.
Every other permission request still goes to you.

Codex turns run with `approvalPolicy: never`, which rejects any MCP call that
needs approval. Agent Center sets `default_tools_approval_mode="approve"` on
the handoff server only; every other server keeps Codex's own rule.

Clarifications by provider:

- **Claude Code, Codex, Antigravity, DeepSeek:** the agent asks through
  `handoff_request_clarification`; the answer arrives as a continuation turn.
- **DeepSeek (DSH):** a pending `AskUserQuestion` with one single-choice
  question is also routed to the Manager and answered in place through the
  question bridge. Other provider questions are not answered automatically.
- **Permission and approval requests** on every provider stay with you.

Deterministic verification, on the fake Claude Code CLI (it shows the loop
works, not that each provider does):

- `tests/handoffRoundTrip.test.ts` runs the whole loop through the real
  runtime supervisor, in `npm run test`.
- `e2e/agents/initiativeAuthorization.spec.ts` runs the basic workflow in the
  desktop app: the Manager proposes an initiative, the person authorizes it
  from the card through the native confirmation, the Manager dispatches a
  handoff, Agent Center creates the Task conversation, the report returns to
  the Manager as a turn, and a requested change runs again in the same
  implementation conversation. Set `E2E_SCREENSHOT_DIR` to capture
  screenshots.
- `e2e/agents/handoffClarifications.spec.ts` runs Phase 5 in the desktop app:
  a routine question answered by the Manager resumes the same run in the
  shared checkout, a structured review's corrections reach the next revision,
  an escalated decision is made from the card through the native confirmation,
  and revoking during an open question ends the run and refuses a late answer.
  `tests/handoffClarifications.test.ts` and
  `tests/handoffCollaboration.test.ts` cover the same rules and the edge cases
  in `npm run test`. The agent-tool clarification loop, including a real
  Manager's answer, has also been checked against real providers (below);
  escalation, review and revision have not.

What has been checked against real providers:

- `tests/handoffRealProviders.test.ts` is opt-in
  (`AC_REAL_PROVIDERS=claude,codex,antigravity,deepseek`) and spends from your
  plans. A
  real implementation agent reads its assignment and submits a report through
  the tools, and the report reaches the Manager. A second scenario has the
  agent call `handoff_request_clarification`, end its turn, receive the
  Manager's answer (given through `respondToClarification`) and report it from
  the same run; the clarification ends `resolved`. A third scenario makes the
  Manager a real conversation on the same provider: its initiative says what
  to answer, and the Manager answers in its own turn with
  `handoff_clarification_respond`, without escalating. The test checks that
  the Manager is recorded as the responder. Claude Code, Codex and Antigravity
  passed all three scenarios on 2026-12-12. DeepSeek (DSH) passed the report
  round trip on 2026-12-10 and has not run the clarification scenarios: this
  machine has no `dsh` and no `DEEPSEEK_API_KEY`. DeepSeek needs
  `dsh` (on PATH, `AC_DSH_COMMAND`, or the DeepSeek Harness app) and
  `DEEPSEEK_API_KEY`.
- DSH: `tests/dshHandoffPatch.test.ts` also checks the generated YAML patch in
  `npm run test`.

## Authorization and trust

The local API has no user authentication, and agents can reach it. So:

- **Every initiative and handoff mutation over HTTP needs the desktop host
  token** (`x-agent-center-host`). Agents change state only through their
  tools. Reads stay open for the UI.
- **The authorization card** calls the `handoffs:control` IPC
  (`desktop/handoffControl`). The main process checks the request came from the
  focused project page, shows a native confirmation for authorize, resume,
  revoke, and cancel (pause needs none), and calls the API with the token. The
  name recorded is the OS user name; a body flag or a name is never proof.
- **Escalated decisions** use the same channel (`decide`): main checks the
  clarification is waiting for you, shows a native confirmation with the
  question and your choice, and posts the decision with the token.
- **There is no fallback.** Outside the desktop app the card explains that
  these actions are only available in the desktop app.
- **Provider answers for a running handoff.** While a conversation is the
  destination of a reserved or running handoff run, the local API answers its
  provider approvals (`POST /api/agent-conversations/:id/approvals/:id`) and
  native questions (`.../questions/:id`) only with the host token
  (`assertPersonAnswersHandoffRun`). Otherwise the Manager, or any agent that
  can reach the API, could allow a permission or answer a question on your
  behalf. In the desktop app every approval and question card answers through
  the same `handoffs:control` channel (`approve` and `answer`), which adds the
  token only for a request from the focused project page. Your click is the
  act, as before, so there is no extra confirmation. Conversations without a
  handoff run answer over the API as before. Outside the desktop app a running
  handoff's approvals and questions cannot be answered. If the database is
  unavailable, no coordinator can be running a handoff, so the check allows
  the answer rather than blocking every conversation.
- **The token never enters an environment.** The desktop app writes it to an
  inherited pipe (file descriptor 3, `AGENT_CENTER_HOST_TOKEN_FD`) when it
  starts a project server (`desktop/spawnProjectServer`), and the server reads
  it once (`readHostToken`). A process's initial environment stays readable to
  every process of the same OS user (`ps eww`) even after `process.env` drops
  it, and agents run as that user. `AGENT_CENTER_PUBLISHING_HOST_TOKEN` remains
  a fallback for tests and scripted servers and is removed on read. A server
  the desktop started (`AGENT_CENTER_DESKTOP=1`) ignores it, so an inherited
  variable can never stand in for the pipe.
- **Agent runtimes do not inherit local credentials.** The environment an
  agent runtime starts with (and so every shell command it runs) drops
  `AGENT_CENTER_BROWSER_CONTROL_TOKEN`, `AGENT_CENTER_PUBLISHING_HOST_TOKEN`
  and `AGENT_CENTER_HOST_TOKEN_FD` (`hideAgentCredentials`). The browser MCP
  server still receives the browser-control token through its own server
  environment, because browser control is a capability agents are given.
- **Remaining limits of a same-user boundary.** An agent running as the same
  OS user can still read another process's memory or environment with
  debugging tools, read the browser MCP server's configuration (which carries
  the browser-control token), and read the supervisor's handoff credential
  files, which are protected only by file permissions. The host token is a process boundary
  against agents calling the HTTP API, not protection against a hostile local
  user.
- Authorization never covers Git merges, deployments, destructive repository
  operations, feature plan or rubric approvals, or provider permission
  bypasses. The feature workflow is unchanged.

## Execution limits

Each scope version has limits: `maxConcurrentRuns` (default 1),
`maxAttemptsPerHandoff` (3), `maxRevisionCycles` (3), `maxTotalAttempts` (20),
and an optional `maxDurationMinutes`. Limits change only through a new scope
version and a new authorization.

- Reaching the concurrency limit makes the next handoff wait.
- Reaching an attempt or revision limit moves the initiative to
  `awaiting_decision`.
- `maxDurationMinutes` bounds one run. The coordinator checks it every cycle
  (about every two seconds) and stops a run that has been running longer,
  recording it as interrupted.
- Per run: at most 5 clarifications and 2 escalations (see Clarifications).
- Agent Center does not track cost or tokens.

## Pause, resume, revoke, cancel

- **Pause** stops new dispatches. Runs that already started finish their turn
  and report.
- **Resume** needs the host and continues with the same authorization.
- **Revoke** stops running turns at once, interrupts their runs, and returns the
  initiative to `awaiting_authorization`.
- **Cancel** closes the initiative, cancels its open handoffs, and stops running
  turns. Cancelling a single handoff stops its run too.

Stopped work is routed to the Manager as a kept message, not a new turn, because
the initiative can no longer continue on its own.

## Recovery

The coordinator (`handoffCoordinator`) runs inside the detached runtime
supervisor, the process that owns every conversation turn, so it keeps working
when no window is open. It acts only from durable records, every cycle:

1. stop runs that must not continue (revoked, cancelled, closed, over time)
2. settle runs whose turn ended
3. record an outcome delivery for each finished run
4. deliver outcomes to Managers
5. assign and reserve queued handoffs
6. deliver reserved runs' instructions
7. advance clarifications: route questions and decisions to Managers, deliver
   answers when the implementation runtime and workspace are free
8. add notices to idle Manager threads

Each send is marked (`submitted_at`) before it starts. After a crash, a marked
delivery is looked up in the destination thread by its marker before anything
is sent again, so a message is never delivered twice. Conversation ownership
that the supervisor cannot confirm is skipped, not guessed. A delivery that
fails three times releases the run and flags the handoff for attention
(`attention_reason`); dispatching again clears it.

The crash windows are covered by `tests/handoffRecovery.test.ts`, which stops
a coordinator between two durable steps and recovers with a fresh one:

- (a) a conversation created before its assignment is reused (creation with
  the planned id is idempotent);
- (b) a reservation made before submission is delivered once;
- (c) a delivery marked submitted before the provider was invoked is sent once;
- (d) instructions that reached the thread before the runtime acknowledged are
  recorded, not resent;
- (e) a report persisted before routing reaches the Manager once;
- (f) a report sent to the Manager is delivered exactly once whether or not it
  reached the thread before the crash.

A test's crash point counts as reached only when the abandoned cycle is
actually parked in it. Window (b) once treated the reserved run itself as the
crash, which let the abandoned cycle keep writing while the test read the
records; that was the intermittent Phase 5 failure.

Clarification deliveries use the same marker-then-send rule with keys
`clarification:<id>:question`, `clarification:<id>:decision:v<scopeVersion>`
and `clarification:<id>:response`, so a question, decision or answer already in
a thread is not sent again after a crash.

A run whose conversation ownership stays uncertain flags the handoff for
attention (`UNCERTAIN_OWNERSHIP_REASON`); the flag clears itself when
ownership is confirmed.

Deleting an implementation conversation cancels a reserved run (the handoff
stays queued for a new destination) or interrupts a running one (the handoff
fails, keeping its history). An archived destination keeps its tools while it
finishes a running run, then gets no new work. Nothing in this module deletes
conversations, worktrees, or branches.

## Storage

The records live in the shared local SQLite database under the schema owner
`handoffs`. Migration v2 adds `handoff_reports` and the recovery columns
(`handoffs.attention_reason`, `handoff_runs.report_requested_at`,
`handoff_deliveries.submitted_at`). Migration v3 adds run execution correlation
columns (`base_commit_sha`, `head_commit_sha`, `instruction_message_id`,
`report_request_message_id`, `model_id`, `runtime_kind`) and a companion
`handoff_run_snapshots` table holding bounded normalized runtime activities
(capped at 200 items, outputs clipped to 8 KB) for historical execution
inspection. Migration v4 adds `handoff_clarifications` (one row per
question, with its escalation, decision, response and outcome). Migration v5
adds `handoff_reviews`, append-only by trigger. Migration v6 (Phase 6) adds
`handoff_runs.permission_requested_at` and the partial index
`handoff_clarifications_waiting_on_manager`. All are forward-only; v1 to v5
are unchanged, and the upgrade from a populated v5 database is covered by
`tests/handoffMigrationV6.test.ts`. When a
conversation is permanently deleted, its snapshots in
`handoff_run_snapshots` are purged so deleted conversation content is never
retained. The records cannot be rebuilt, so `npm run db:backup` covers them;
back up before upgrading. Conversation files stay authoritative for
transcripts; handoff records refer to conversations and messages by id and
never copy full transcripts.

## HTTP API

```text
GET  /api/initiatives?managerConversationId&status&limit&cursor
POST /api/initiatives                            # host token
GET  /api/initiatives/:id                        # initiative, scope versions, authorizations, handoffs
GET  /api/initiatives/:id/history?after&limit
POST /api/initiatives/:id/scope                  # host token
POST /api/initiatives/:id/authorization-request  # host token
POST /api/initiatives/:id/authorize              # host token; { confirmHuman, authorizedBy, expectedScopeVersion, note? }
POST /api/initiatives/:id/pause|resume|revoke|cancel  # host token; { confirmHuman, actedBy, reason? }
GET  /api/handoffs?initiativeId&managerConversationId&destinationConversationId&status&limit&cursor
POST /api/handoffs                               # host token
GET  /api/handoffs/overview?conversationId&filter&limit&cursor   # panel read model
GET  /api/handoffs/:id?evidence=1                # handoff, revisions, attempts, deliveries, reports, attention
GET  /api/handoffs/:id/runs/:runId/execution     # run-scoped live or historical execution output, plan, tools, interactions
GET  /api/handoffs/:id/runs/:runId/artifacts     # run-scoped files, tests, screenshots, attachments, previews with provenance
GET  /api/handoffs/:id/runs/:runId/diff?path&source  # lazy-loaded per-file diff (turn_diff | commit_range | current_worktree)
GET  /api/handoffs/:id/runs/:runId/artifact-file?path  # workspace-validated static artifact reader (nosniff + sandbox CSP)
GET  /api/handoffs/:id/history
GET  /api/handoffs/decisions?managerConversationId   # escalations waiting for the person
GET  /api/handoffs/clarifications/:id
POST /api/handoffs/clarifications/:id/decision   # host token; { confirmHuman, decidedBy, choice?, note? }
POST /api/handoffs/:id/revisions                 # host token
POST /api/handoffs/:id/destination               # host token
POST /api/handoffs/:id/cancel                    # host token
```

Errors: 400 invalid input or ineligible conversation, 403 missing host token,
404 not found in this project, 409 invalid transition or stale version.

### Live updates

Every handoff change reaches `/api/events` as
`{ type: 'handoffs-changed', sequence, initiativeIds, handoffIds, at }`: ids
only, never titles, scopes or transcripts.

- HTTP mutations announce after their transaction commits.
- Changes made in the runtime supervisor (the coordinator and the agents'
  tools) are published after each coordinator cycle, and every tool call that
  changes state starts a cycle:
  the supervisor compares the newest `handoff_events.sequence` with the last
  one it wrote to `handoffs/changes.json` in the project's data folder and, only when events
  advanced, rewrites that file atomically with the ids those events touched.
  The API's project file watcher sees the file and broadcasts it.
- The API remembers the last sequence it announced per project, so the same
  change is never broadcast twice, whichever path saw it first. The signal file
  is internal and never appears as a project file change.

The card, the panel, the tab counter and the inline cards share these
resources and refresh on the event; nothing polls while the event stream is
connected. While it is down the panel refreshes every 60 seconds and on
reconnect.

## Workspace safety

Implementation conversations follow `workspaces.agentWorktrees`. With
worktrees, each runs in its own checkout (canonicalized per worktree path) and
initiatives run up to their own `maxConcurrentRuns`, independently of other
Managers and manual conversations. Without them, every shared-checkout
conversation edits the same canonical project root, so the runtime supervisor
coordinates both autonomous handoffs and manually initiated conversations:

- A handoff waits while any other handoff or manual conversation is active in
  the shared checkout (`dispatch_waiting` with the blocker reason).
- A manually initiated turn sent to a shared-checkout conversation while
  another conversation or handoff owns that checkout is durably queued in
  `agent-runtime/workspace-queue.json` in the project's data folder (with a visible waiting
  reason) and drains automatically once the checkout becomes free or after
  supervisor recovery. Archiving or deleting a queued conversation removes its
  queued turns cleanly.
- **Answering in a shared checkout.** An implementation run waiting for its
  Manager's answer does not block that Manager only when its turn has ended
  (it asked through `handoff_request_clarification`). It still blocks every
  other conversation. A live turn always blocks, including one blocked on a
  provider question: Agent Center cannot prove that a waiting provider has no
  background command or parallel tool still writing, so a live provider
  question in a shared checkout stays with you instead of going to the
  Manager. Uncertain ownership always blocks. The answer is delivered only
  after the Manager's turn ends and the checkout is free, so two write-capable
  turns never overlap, and a waiting implementation never deadlocks its
  Manager.
- **Manager turns are not assumed read-only.** A Manager turn takes the
  workspace like any other turn.
- **A decision you have not made holds the checkout.** An implementation run
  suspended on an escalated question is still running, so in a shared
  checkout it blocks every conversation except its own Manager. Other
  Managers' and manual turns queue until you decide, or until the run is
  cancelled or revoked.
- **Limitation:** coordination covers turns managed by Agent Center's runtime
  supervisor; external terminals, editors, or processes started outside Agent
  Center are not serialized against the shared checkout.

`tests/handoffMultiManager.test.ts` and `tests/handoffObservability.test.ts`
cover isolated worktrees, multi-Manager shared-checkout serialization, and
manual-versus-handoff coordination.

## Concurrency

Every mutation runs in one `BEGIN IMMEDIATE` transaction and writes its event
with the state change. Storage enforces one active authorization per
initiative, one open assignment per handoff, one active run per destination and
per handoff, unique delivery keys, one report per run, and immutability of
frozen records. Every coordinator action on a conversation runs under the same
per-conversation lock as sends, archiving, and deletion.

`scripts/soakHandoffs/soakHandoffs.ts` exercises this under load on the fake
runtime, in a temporary root:
`node --import tsx --import ./tests/setupTestEnv.ts scripts/soakHandoffs/soakHandoffs.ts --minutes 30 --managers 8`.
It cycles report, revision, permission, decision and failure handoffs across
Managers. Every 10 rounds it checks that the SQL attention count equals the
items listed, `quick_check`, foreign keys and delivery attempts. At the end it
drains every handoff and checks that no Manager received another Manager's
turn. It exits 1 on any failure. A 30-minute run with 8 Managers on
2026-12-12 (Apple silicon, Node 26) took 1,421 handoffs to accepted with 1,989
runs, 568 clarifications, 1,705 reviews and 34,466 events. It had no failures
or coordinator errors, and RSS was 291 MiB at the start and 175 MiB at the
end. `scripts/benchmarkHandoffs` measures the overview and attention queries.

## Provider capabilities

Status per provider. "Real" means checked against the real provider by
`tests/handoffRealProviders.test.ts`; "deterministic" means checked by the
fake runtime or the fake Claude Code CLI in `npm run test` / `npm run
test:e2e`, which proves Agent Center's behavior, not the provider's.

| Capability                                | Claude Code   | Codex         | DeepSeek (DSH) | Antigravity   |
| ----------------------------------------- | ------------- | ------------- | -------------- | ------------- |
| Handoff tools registered, authenticated   | Real          | Real          | Real           | Real          |
| Assignment, instructions, report          | Real          | Real          | Real           | Real          |
| Agent-tool clarification and continuation | Real          | Real          | Deterministic  | Real          |
| Native question answered by the Manager   | Unsupported   | Unsupported   | Deterministic  | Unsupported   |
| Manager answers in its own turn           | Real          | Real          | Deterministic  | Real          |
| Escalation and your decision              | Deterministic | Deterministic | Deterministic  | Deterministic |
| Privileged permissions stay with you      | Deterministic | Deterministic | Deterministic  | Deterministic |
| Evidence, review, targeted revision       | Deterministic | Deterministic | Deterministic  | Deterministic |
| Cancellation and recovery                 | Deterministic | Deterministic | Deterministic  | Deterministic |

Real checks: Claude Code, Codex and Antigravity on 2026-12-12 for the report
round trip, the agent-tool clarification loop and a Manager answering in its
own turn; DSH on 2026-12-10 for the report round trip only. No real provider
has run escalation, review or revision; those rows stay deterministic.
Privileged permissions are deterministic because Agent Center starts Codex
with `approvalPolicy: never` and the fakes raise the requests on purpose. "Unsupported" native
questions fall back safely: the agent uses `handoff_request_clarification`,
and a provider's own question stays with you.

`e2e/agents/handoffProviderRequests.spec.ts` drives the desktop app on fakes
for the two provider-request rows:

- A fake Codex app server (`tests/helpers/fakeCodex.mjs`) sends a
  `commandExecution/requestApproval` request. The run shows a `permission`
  attention, the Manager never sees it, an API call without the host token is
  refused, and your Allow in the conversation resumes the same run.
- The fake Claude Code CLI writes the DSH question bridge's files. In the
  shared checkout the question stays with you. With agent worktrees it goes
  to the Manager, whose answer resumes the run.

Agent Center starts Codex threads with `approvalPolicy: never`, so a real
Codex rarely asks for a permission at all.

## Operations

- **Databases.** Handoff records live in the local SQLite database
  ([Local database](./local-database.md)): tests always use an isolated file,
  and a development checkout never applies pending migrations to your primary
  database by itself.
- **Recovery.** The supervisor reconciles durable records after a restart:
  deliveries carry idempotency keys and a `submitted_at` mark, instructions
  and reports already in a thread are recognized there before anything is
  resent, and ownership that cannot be confirmed raises attention instead of
  restarting a turn. Agent Center cannot guarantee that a provider executed a
  turn exactly once: a turn whose submission cannot be confirmed is
  reconciled from the thread, not blindly retried.
- **Native answers.** A DSH answer is written exclusively to
  `answer-<questionId>.json` for the exact pending question id, so a stale
  file cannot answer a new question and a human and a Manager cannot both
  win. Writing the file does not prove the provider consumed it. The
  clarification is marked resolved once the file is written; if the provider
  is still waiting on the same question id on a later cycle, the question is
  not routed again but handed to you (attention `clarification`), so an
  unconsumed answer never leaves the run silently stuck.
- **History.** Scope versions, authorizations, revisions, runs, reports,
  clarifications, decisions and reviews are kept. Run snapshots are bounded
  (200 activities, 8 KB per output) and purged when their conversation is
  permanently deleted. Diffs and artifacts that live in a worktree become
  unavailable when the worktree or branch is removed; the panel marks them
  missing rather than showing the current checkout as history.
- **External processes.** Coordination covers turns Agent Center's runtime
  supervisor manages. Terminals, editors and processes started outside it are
  not serialized against a shared checkout.

## Troubleshooting

- **A handoff stays queued.** The panel shows why (`dispatch_waiting`): a busy
  shared checkout, the implementation conversation running another handoff,
  or the initiative's `maxConcurrentRuns`. It starts on its own when that
  clears. A paused or unauthorized initiative also holds it.
- **Waiting for Manager.** Routine: the Manager has the question or the
  report. If the Manager conversation is archived or deleted, the handoff
  shows attention; unarchive the Manager or cancel the handoff.
- **Decision pending.** Open the Manager conversation; the decision card is
  above the composer (desktop app only).
- **Permission pending.** Open the implementation conversation from the
  attention entry and answer the approval there. No Manager can answer it.
- **Runtime ownership uncertain.** Another process may still own the turn.
  Agent Center waits; check the implementation conversation, stop the stray
  process if there is one, and the flag clears when ownership is certain.
- **Delivery failed.** After three attempts the clarification fails or the
  handoff is flagged; the attention entry names the error. Fix the cause
  (provider sign-in, usage limit, API key in model settings) and ask the
  Manager to dispatch again.
- **Execution or collaboration limit reached.** The initiative waits for your
  decision. Limits change only with a new scope version and authorization.
- **Initiative revoked.** Running work was interrupted and nothing resumes
  until you authorize a scope again.
- **Missing historical evidence.** The worktree, branch or conversation that
  held it was removed; the run's recorded report, review and bounded snapshot
  remain.
- **Event stream disconnected.** The panel refreshes every 60 seconds and on
  reconnect; reload the window if it stays stale.
- **Migration checksum mismatch or development migration refused.** See
  [Local database](./local-database.md#troubleshooting). Never edit an
  applied migration or the ledger.

## Known limitations

- Only DSH exposes provider questions Agent Center can answer in place; other
  providers' agents must use `handoff_request_clarification`. In a shared
  checkout a DSH question stays with you (see Workspace safety).
- Escalation, review and revision have been verified on the deterministic
  runtime and the fake CLIs only. The agent-tool clarification loop, with a
  real Manager answering, has been verified on real Claude Code, Codex and
  Antigravity.
- `attention_reason` holds one reason; a newer reason replaces an older one
  until the Manager dispatches again.
- A provider that asks for a permission and a question in the same turn is
  shown as one permission entry.
- Protection against processes running as the same OS user is limited (see
  Authorization and trust).
- While a provider permission is pending, the handoff's status reads
  "Clarification required". The attention entry beneath it says it is a
  permission and links to where you answer it.
- In a shared checkout, an escalated decision you have not made holds the
  checkout, and other conversations queue (see Workspace safety).
- Provider approvals and questions of a running handoff can be answered only
  in the desktop app.
