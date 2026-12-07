# Agent handoffs

A Manager conversation plans work with you, gets your authorization for an
initiative, and coordinates implementation conversations within it. This page
describes the foundation that exists today (Phase 1) and what is still missing.

**What works now:** the built-in Manager agent type, plus persisted, validated
records for initiatives, authorizations, handoffs, revisions, assignments,
execution attempts, deliveries, and their history, with an HTTP API.

**What does not exist yet:** Agent Center does not start implementation agents,
dispatch handoffs, route reports, retry, or review on its own. There are no MCP
handoff tools, no Handoffs panel, and no inline handoff cards. The Manager's
prompt says so, and it writes handoffs into its conversation for you to pass on.

## The Manager agent type

`manager` (Manager) is a built-in type: "Plan, delegate, coordinate, and review
implementations." Start it from New Agent like any other type. Each conversation
keeps its own objective, model, effort, and history, and you can run as many as
you like. There are no Manager subtypes.

Only a conversation started from the built-in type can originate initiatives and
handoffs. At creation a conversation from any built-in type stores
`typeBuiltIn: true` next to its `typeId`, and the handoff domain checks both
(`isManagerConversation`). A title, type name, prompt, or a custom type called
"Manager" never grants the capability. If a project already stored a custom type
with the id `manager`, it is kept under the id `custom-manager` with its name and
prompt intact. Conversations created from it keep `typeId: manager`, have no
built-in marker, and are not Managers. They are still listed in the Manager group.

The prompt is assembled by `buildManagerAgentPrompt`
(`src/core/agents/managerAgentPrompt`) from capability flags. All of them are off
in Phase 1. Conversations snapshot the prompt, so turning a capability on later
affects only new Manager conversations. The Manager's delegation-first behavior
comes from the prompt alone: it has the normal shell and file tools, and its
prompt is not a security boundary.

## Domain

The domain lives in the `handoffs` module (`src/modules/handoffs/{core,server}`).
Its contracts are in `src/schemas/handoff.schema.ts`. The UI, the API, and future
agent tools call the same core operations.

- An **initiative** belongs to one project and one Manager conversation. It has a
  title, an objective, and a list of immutable **scope versions**. Each version
  holds the scope, requirements, constraints, acceptance criteria, exclusions,
  and execution limits. A Manager can own many initiatives.
- An **authorization** approves one exact scope version and copies its limits.
  At most one authorization is active per initiative. A new scope version is
  never covered by an earlier authorization. Authorizing it supersedes the old
  authorization, and the old record is kept.
- A **handoff** belongs to one initiative, and through it to that project and
  Manager. Storage rejects moving it to another initiative. Handoffs can relate to
  an earlier handoff (`relatedHandoffId`).
- A **revision** holds the complete instructions: objective, instructions,
  requirements, constraints, acceptance criteria, verification, the scope version
  it was written under, and an optional source message id. Revisions are append
  only. The first run that reserves a revision commits it, and storage refuses
  any later change. Editing instructions means writing a new revision.
- An **assignment** records which conversation a handoff is sent to. Replacing
  the destination ends the current assignment and keeps it in the history.
- A **run** is one execution attempt of one revision. It records the
  authorization, scope version, assignment, and destination it used, and refers
  to existing activity session, provider session or turn, workspace, branch, and
  report message ids. It does not copy them.
- A **delivery** records one logical message between the Manager and an
  implementation conversation, with a purpose, a status, an attempt count, and a
  unique idempotency key.
- **Events** form an append-only history of every transition. Each one records
  its actor, scope version, revision, authorization, run, or delivery. An event is
  written in the same transaction as its state change.

### Lifecycles

Initiative: `draft → awaiting_authorization → authorized → active`, with
`awaiting_decision` and `paused` side states, ending in `completed`, `failed`,
or `cancelled`. Authorization status is separate: `active`, `superseded`,
`revoked`, or `closed`. Pausing keeps the authorization. Revoking it, or changing
the scope, sends the initiative back to `awaiting_authorization`.

Handoff: `draft → ready → queued → implementing → awaiting_review →
accepted`, plus `clarification_required`, `changes_requested`, `failed`, and
`cancelled`. A handoff becomes `ready` once it has a revision and a destination.
There is no approval for individual handoffs. `accepted` and `cancelled` are
final, and storage refuses to reopen them. Accepting a handoff accepts its
delegated outcome only. It never merges, deploys, or approves a feature plan.

Run: `reserved → running → completed | failed | interrupted`, or
`reserved → cancelled` when the reservation is released.

Both transition tables live in `handoffLifecycle`. Every change goes through a
named operation, and no operation sets an arbitrary status.

### Reserving a run

`reserveHandoffRun` is the gate that the Phase 2 dispatcher will call. It
requires all of the following:

- an initiative in `authorized` or `active` state, with an active authorization
  of the current scope version
- a current revision written under that authorized scope version, so stale
  scope references are rejected
- an existing Manager conversation, so deleting the Manager stops new work
- an existing, unarchived, eligible destination: a Task or custom-type
  conversation that is not the Manager or another Manager, not a feature agent,
  and not the setup assistant or content creator
- no other reserved or running run on that destination; a partial unique index
  enforces this in storage as well
- room under the authorized limits

A failed attempt keeps its record. A retry is a new run.

### Execution limits

Each scope version has limits: `maxConcurrentRuns` (default 1),
`maxAttemptsPerHandoff` (3), `maxRevisionCycles` (3, counted as revisions written
after the first dispatch), and `maxTotalAttempts` (20). The optional
`maxDurationMinutes` is stored but not measured. Agent Center does not track
cost or tokens. Limits change only through a new scope version, which needs a new
human authorization, so a Manager cannot raise its own limits. Reaching an
attempt or revision limit records `execution_limit_reached` and moves the
initiative to `awaiting_decision`. Reaching the concurrency limit only refuses
the reservation. These limits are separate from provider subscription limits and
from runtime permission prompts.

## Authorization and trust

The local API has no user authentication, and agents run with shell access on
the same machine. A `confirmHuman` flag or a name in the request body is
therefore recorded but never trusted as proof that a human acted.

- **Authorize** and **resume** can raise or restore what a Manager is allowed to
  do. They require the desktop host token in the `x-agent-center-host` header.
  It is the same secret the Electron main process already uses for publishing.
  The main process mints it, the server removes it from its environment at
  startup, and agents never inherit it. Without the token these operations fail
  with `E_REPOSITORY_BOUNDARY` (403). Outside the desktop app there is no token,
  so authorization is unavailable.
- **Pause**, **revoke**, and **cancel** only restrict what a Manager can do. They
  accept `confirmHuman` and record whether the token was present
  (`actor.trusted`).
- Creating initiatives, revising scope, requesting authorization, creating
  handoffs and revisions, and assigning destinations validate the referenced
  Manager conversation by its built-in identity. The API does not yet
  authenticate which conversation made the call. Phase 2 must bind agent-facing
  tools to the calling conversation before any autonomous mutation is enabled.
- Initiative authorization never authorizes Git merges, deployments,
  destructive repository operations, feature plan or rubric approvals, or
  provider permission bypasses. The feature workflow is unchanged.

No desktop UI sends the host token yet. Phase 1 therefore has no way for a
person to authorize an initiative from the app. That arrives with the
authorization UI and a main-process IPC bridge. Tests call the core directly or
send the token.

## Storage and deletion

The records live in the shared local SQLite database under the schema owner
`handoffs` (tables `initiatives`, `initiative_scope_versions`,
`initiative_authorizations`, `handoffs`, `handoff_revisions`,
`handoff_assignments`, `handoff_runs`, `handoff_deliveries`, `handoff_events`).
They are operational records that cannot be rebuilt, so `npm run db:backup`
covers them. Every row carries or inherits the permanent activity project id,
and every query filters by it.

Conversation files stay authoritative for transcripts, and handoff records refer
to conversations and messages only by id. Deleting a conversation through the
existing actions does not touch handoff records. The handoff's instructions,
authorizations, and history stay, so earlier work can still be explained. The
conversation's messages are not copied anywhere. A deleted destination is no
longer eligible and can be replaced. A deleted Manager stops every one of its
initiatives from reserving new work. Cancelling or completing an initiative or
handoff never deletes conversations, worktrees, or branches.

## HTTP API

```text
GET  /api/initiatives?managerConversationId&status&limit&cursor
POST /api/initiatives                         # create a draft with scope version 1
GET  /api/initiatives/:id                     # initiative, scope versions, authorizations, handoffs
GET  /api/initiatives/:id/history?after&limit # append-only events
POST /api/initiatives/:id/scope               # { expectedScopeVersion, reason, scope }
POST /api/initiatives/:id/authorization-request  # { expectedScopeVersion }
POST /api/initiatives/:id/authorize           # host token; { confirmHuman, authorizedBy, expectedScopeVersion, note? }
POST /api/initiatives/:id/pause               # { confirmHuman, actedBy, reason? }
POST /api/initiatives/:id/resume              # host token; same body
POST /api/initiatives/:id/revoke              # same body
POST /api/initiatives/:id/cancel              # same body
GET  /api/handoffs?initiativeId&managerConversationId&destinationConversationId&status&limit&cursor
POST /api/handoffs                            # { initiativeId, title, objective, relatedHandoffId?, revision? }
GET  /api/handoffs/:id                        # handoff, revisions, assignments, runs, deliveries
GET  /api/handoffs/:id/history
POST /api/handoffs/:id/revisions              # { expectedRevision, objective, instructions, ... }
POST /api/handoffs/:id/destination            # { conversationId, expectedConversationId, reason? }
POST /api/handoffs/:id/cancel                 # { confirmHuman, actedBy, reason? }
```

Lists are newest first, return at most 100 items, and continue from
`nextCursor`. The destination filter matches every conversation a handoff was
ever assigned to. Errors use the standard shape:

- 400: invalid input, a non-Manager origin, or an ineligible destination
- 403: missing host token
- 404: not found in this project
- 409: an invalid transition, a stale scope or revision, a destination that
  changed, a busy destination, or a reached limit

Every mutation broadcasts a `handoffs-changed` event on `/api/events`.

Runs, reviews, deliveries, decision requests, and initiative completion are core
operations only (`reserveHandoffRun`, `startHandoffRun`, `finishHandoffRun`,
`releaseHandoffRun`, `reviewHandoff`, `recordHandoffDelivery`,
`recordHandoffDeliveryOutcome`, `requestInitiativeDecision`, `closeInitiative`).
They have no HTTP endpoints until the runtime phase.

## Concurrency

Every mutation runs in one `BEGIN IMMEDIATE` transaction. It re-reads state
inside the transaction and writes the state change and its event together. Scope
revisions, authorizations, and revisions carry the version the caller saw and
fail when it is stale. Assignments carry the destination the caller saw. Storage
backs the domain checks with these rules:

- one active authorization per initiative
- one open assignment per handoff
- one active run per destination conversation and per handoff
- unique delivery idempotency keys per project
- composite foreign keys that tie handoffs, revisions, runs, and authorizations
  to their initiative
- triggers that keep immutable records immutable

Conversation checks read files before the transaction. A conversation deleted in
that window is caught at the next reservation. Records persist across restarts.
The database records reserved and running runs and pending deliveries, so the
runtime phase can reconcile work that was interrupted.

## Next phase integration points

- **Assignment service.** Decide between a new Task conversation and reuse from
  `relatedHandoffId`, assignment history, and run outcomes. Create it with
  `createAgentConversation`, then call `assignHandoffDestination`.
- **Dispatch.** Take the destination with `reserveHandoffRun`. Record the
  instructions with `recordHandoffDelivery` (key
  `instructions:<handoff>:<revision>`), then send the message through
  `conversationRunner` (`src/server/agents/conversationRunner`). After that, call
  `startHandoffRun` with the activity and provider session ids. Call
  `releaseHandoffRun` if sending fails. Respect the conversation's existing
  `workingSince` busy state as well as the reservation.
- **Completion.** Use the runner's turn-end hook to call `finishHandoffRun` with
  the report message id. Route the report with an `implementation_report`
  delivery.
- **Agent tools.** Expose the Manager and implementation operations through MCP
  or the CLI only after the caller is bound to its own conversation by a
  server-issued per-conversation credential. Never accept the caller's
  conversation id as given.
- **Recovery.** At startup, reconcile `reserved` and `running` runs and `pending`
  or `failed` deliveries against `runtimeRecovery`. Revocation and cancellation
  leave running runs alone today. The supervisor must interrupt them and call
  `finishHandoffRun` with `interrupted`.
- **Authorization UI.** Add a main-process IPC call that sends
  `x-agent-center-host`, in the same way publishing does.
