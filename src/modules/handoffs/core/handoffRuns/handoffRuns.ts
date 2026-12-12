import { cancelRunClarifications } from '../handoffClarifications/clarificationRecords'
import { z } from 'zod'

import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import type { HandoffActor, HandoffRun } from '../../../../schemas/handoff.schema'
import {
  requireDestinationConversation,
  requireManagerConversation,
} from '../handoffConversations/handoffConversations'
import {
  activeRunStatuses,
  assertHandoffTransition,
  executableInitiativeStatuses,
} from '../handoffLifecycle/handoffLifecycle'
import {
  conflict,
  invalidTransition,
  newId,
  notFound,
  now,
  openHandoffStore,
  parseInput,
  readActiveAuthorization,
  readHandoffRow,
  readInitiativeRow,
  recordEvent,
  toRun,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'

/**
 * Execution attempts. Phase 1 records them and enforces their invariants; it
 * never starts a provider turn. The runtime phase calls these operations from
 * the dispatch service so every attempt is tied to the revision, the
 * authorization, and the destination it used.
 */

const activeStatusList = activeRunStatuses.map((status) => `'${status}'`).join(', ')

const runReferencesSchema = z
  .object({
    activitySessionId: z.string().trim().min(1).max(200).optional(),
    providerSessionId: z.string().trim().min(1).max(200).optional(),
    providerTurnId: z.string().trim().min(1).max(200).optional(),
    workspaceId: z.string().trim().min(1).max(200).optional(),
    workspaceBranch: z.string().trim().min(1).max(500).optional(),
    baseCommitSha: z.string().trim().min(4).max(80).optional(),
    instructionMessageId: z.string().trim().min(1).max(80).optional(),
    modelId: z.string().trim().min(1).max(200).optional(),
    runtimeKind: z.string().trim().min(1).max(80).optional(),
  })
  .strict()

const runOutcomeSchema = z
  .object({
    status: z.enum(['completed', 'failed', 'interrupted']),
    reportMessageId: z.string().trim().min(1).max(80).optional(),
    headCommitSha: z.string().trim().min(4).max(80).optional(),
    failure: z.string().trim().min(1).max(4_000).optional(),
  })
  .strict()
  .refine((outcome) => outcome.status === 'completed' || Boolean(outcome.failure), {
    message: 'A failed or interrupted run records why.',
  })

function readRunRow(props: { store: HandoffStore; runId: string }): HandoffRun {
  const row = props.store.database
    .prepare('SELECT * FROM handoff_runs WHERE id = ? AND project_id = ?')
    .get(props.runId, props.store.projectId) as Row | undefined
  if (!row) throw notFound('This handoff run does not exist in this project.')
  return toRun(row)
}

const count = (props: { store: HandoffStore; sql: string; values: string[] }): number =>
  Number(
    (props.store.database.prepare(props.sql).get(...props.values) as { total: number })
      .total,
  )

/**
 * Reserves the handoff's destination for one attempt at its current revision.
 * Requires an executable initiative whose active authorization approved the
 * current scope version, a revision written under that scope version, an
 * eligible destination with no other active run, and room under every
 * execution limit. Reserving commits the revision: it is immutable from now.
 */
export async function reserveHandoffRun(props: {
  root: string
  handoffId: string
}): Promise<{ run: HandoffRun }> {
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readHandoffRow({ store, handoffId: props.handoffId })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  if (!existing.destinationConversationId)
    throw invalidTransition(
      'A handoff needs a destination conversation before it can run.',
    )
  await requireDestinationConversation({
    root: props.root,
    conversationId: existing.destinationConversationId,
    managerConversationId: existing.managerConversationId,
  })
  const at = now()
  const id = newId()
  const { result } = runTransaction({
    database: store.database,
    run: (): { limit: string | null } => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      const initiative = readInitiativeRow({ store, initiativeId: handoff.initiativeId })
      if (!executableInitiativeStatuses.includes(initiative.status))
        throw invalidTransition(
          `An initiative in the ${initiative.status} state cannot start new implementation work.`,
        )
      const authorization = readActiveAuthorization({
        store,
        initiativeId: initiative.id,
      })
      if (!authorization || authorization.scopeVersion !== initiative.currentScopeVersion)
        throw invalidTransition(
          'The initiative’s current scope version is not authorized.',
        )
      if (handoff.destinationConversationId !== existing.destinationConversationId)
        throw conflict('The handoff destination changed. Retry the reservation.')
      // A queued handoff already holds a durable dispatch request; anything else moves to queued now.
      if (handoff.status !== 'queued')
        assertHandoffTransition({ from: handoff.status, to: 'queued' })
      const revision = store.database
        .prepare(
          'SELECT scope_version FROM handoff_revisions WHERE handoff_id = ? AND revision = ?',
        )
        .get(handoff.id, handoff.currentRevision) as { scope_version: number } | undefined
      if (!revision) throw invalidTransition('The handoff has no instructions to run.')
      if (Number(revision.scope_version) !== authorization.scopeVersion)
        throw invalidTransition(
          `Revision ${handoff.currentRevision} was written under scope version ${revision.scope_version}, but scope version ${authorization.scopeVersion} is authorized. Write a new revision under the authorized scope.`,
        )
      const busy = store.database
        .prepare(
          `SELECT 1 FROM handoff_runs WHERE project_id = ? AND destination_conversation_id = ? AND status IN (${activeStatusList})`,
        )
        .get(store.projectId, handoff.destinationConversationId)
      if (busy)
        throw conflict(
          'The destination conversation is already reserved by another handoff run.',
          { wait: true },
        )
      const { limits } = authorization
      const exceeded = [
        {
          limit: 'maxConcurrentRuns',
          value: limits.maxConcurrentRuns,
          used: count({
            store,
            sql: `SELECT COUNT(*) AS total FROM handoff_runs WHERE initiative_id = ? AND status IN (${activeStatusList})`,
            values: [initiative.id],
          }),
        },
        {
          limit: 'maxAttemptsPerHandoff',
          value: limits.maxAttemptsPerHandoff,
          used: count({
            store,
            sql: "SELECT COUNT(*) AS total FROM handoff_runs WHERE handoff_id = ? AND status <> 'cancelled'",
            values: [handoff.id],
          }),
        },
        {
          limit: 'maxTotalAttempts',
          value: limits.maxTotalAttempts,
          used: count({
            store,
            sql: "SELECT COUNT(*) AS total FROM handoff_runs WHERE initiative_id = ? AND status <> 'cancelled'",
            values: [initiative.id],
          }),
        },
      ].find((check) => check.used >= check.value)
      // Concurrency frees itself when a run ends, so it is a wait, not a reached limit.
      if (exceeded?.limit === 'maxConcurrentRuns') return { limit: exceeded.limit }
      if (exceeded) {
        // The attempt limits need a human.
        store.database
          .prepare(
            "UPDATE initiatives SET status = 'awaiting_decision', updated_at = ? WHERE id = ?",
          )
          .run(at, initiative.id)
        recordEvent({
          store,
          initiativeId: initiative.id,
          handoffId: handoff.id,
          type: 'execution_limit_reached',
          actor: { kind: 'system', reason: exceeded.limit },
          occurredAt: at,
          authorizationId: authorization.id,
          details: { limit: exceeded.limit, value: exceeded.value },
        })
        return { limit: exceeded.limit }
      }
      const assignment = store.database
        .prepare(
          'SELECT id FROM handoff_assignments WHERE handoff_id = ? AND ended_at IS NULL',
        )
        .get(handoff.id) as { id: string }
      store.database
        .prepare(
          `INSERT INTO handoff_runs (id, project_id, initiative_id, handoff_id, revision, authorization_id, scope_version, assignment_id, destination_conversation_id, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?)`,
        )
        .run(
          id,
          store.projectId,
          initiative.id,
          handoff.id,
          handoff.currentRevision,
          authorization.id,
          authorization.scopeVersion,
          assignment.id,
          handoff.destinationConversationId,
          at,
        )
      store.database
        .prepare(
          'UPDATE handoff_revisions SET committed_at = ? WHERE handoff_id = ? AND revision = ? AND committed_at IS NULL',
        )
        .run(at, handoff.id, handoff.currentRevision)
      store.database
        .prepare(
          "UPDATE handoffs SET status = 'queued', attention_reason = NULL, updated_at = ? WHERE id = ?",
        )
        .run(at, handoff.id)
      if (initiative.status === 'authorized')
        store.database
          .prepare(
            "UPDATE initiatives SET status = 'active', updated_at = ? WHERE id = ?",
          )
          .run(at, initiative.id)
      recordEvent({
        store,
        initiativeId: initiative.id,
        handoffId: handoff.id,
        runId: id,
        type: 'dispatch_requested',
        actor: { kind: 'conversation', conversationId: handoff.managerConversationId },
        occurredAt: at,
        revision: handoff.currentRevision,
        scopeVersion: authorization.scopeVersion,
        authorizationId: authorization.id,
        details: { destinationConversationId: handoff.destinationConversationId },
      })
      return { limit: null }
    },
  })
  if (result.limit === 'maxConcurrentRuns')
    throw conflict(
      'The initiative is already running as many implementations as it allows.',
      {
        limit: result.limit,
        wait: true,
      },
    )
  if (result.limit)
    throw conflict(`The initiative reached its ${result.limit} limit.`, {
      limit: result.limit,
    })
  return { run: readRunRow({ store, runId: id }) }
}

/**
 * Records that the runtime started the reserved attempt, with the existing
 * activity, provider, and workspace identities it used. The authorization the
 * run was reserved under must still be the active one.
 */
export async function startHandoffRun(props: {
  root: string
  runId: string
  references: unknown
}): Promise<{ run: HandoffRun }> {
  const references = parseInput({ schema: runReferencesSchema, value: props.references })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const run = readRunRow({ store, runId: props.runId })
      if (run.status !== 'reserved')
        throw invalidTransition(`A run in the ${run.status} state cannot start.`)
      const initiative = readInitiativeRow({ store, initiativeId: run.initiativeId })
      const authorization = readActiveAuthorization({
        store,
        initiativeId: initiative.id,
      })
      if (
        !executableInitiativeStatuses.includes(initiative.status) ||
        authorization?.id !== run.authorizationId
      )
        throw invalidTransition(
          'The authorization this run was reserved under is no longer active.',
        )
      const handoff = readHandoffRow({ store, handoffId: run.handoffId })
      assertHandoffTransition({ from: handoff.status, to: 'implementing' })
      store.database
        .prepare(
          `UPDATE handoff_runs SET status = 'running', started_at = ?, activity_session_id = ?, provider_session_id = ?, provider_turn_id = ?, workspace_id = ?, workspace_branch = ?, base_commit_sha = ?, instruction_message_id = ?, model_id = ?, runtime_kind = ?
           WHERE id = ?`,
        )
        .run(
          at,
          references.activitySessionId ?? null,
          references.providerSessionId ?? null,
          references.providerTurnId ?? null,
          references.workspaceId ?? null,
          references.workspaceBranch ?? null,
          references.baseCommitSha ?? null,
          references.instructionMessageId ?? null,
          references.modelId ?? null,
          references.runtimeKind ?? null,
          run.id,
        )
      store.database
        .prepare(
          "UPDATE handoffs SET status = 'implementing', updated_at = ? WHERE id = ?",
        )
        .run(at, handoff.id)
      recordEvent({
        store,
        initiativeId: run.initiativeId,
        handoffId: run.handoffId,
        runId: run.id,
        type: 'implementation_started',
        actor: { kind: 'conversation', conversationId: run.destinationConversationId },
        occurredAt: at,
        revision: run.revision,
        authorizationId: run.authorizationId,
        details: references,
      })
    },
  })
  return { run: readRunRow({ store, runId: props.runId }) }
}

/**
 * Records how a running attempt ended. A completed run moves the handoff to
 * review; a failed or interrupted one keeps its history and the handoff can be
 * retried as a new run. A handoff cancelled meanwhile stays cancelled.
 */
export async function finishHandoffRun(props: {
  root: string
  runId: string
  outcome: unknown
}): Promise<{ run: HandoffRun }> {
  const outcome = parseInput({ schema: runOutcomeSchema, value: props.outcome })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const run = readRunRow({ store, runId: props.runId })
      if (run.status !== 'running')
        throw invalidTransition(`A run in the ${run.status} state cannot finish.`)
      store.database
        .prepare(
          'UPDATE handoff_runs SET status = ?, completed_at = ?, report_message_id = ?, head_commit_sha = ?, failure = ? WHERE id = ?',
        )
        .run(
          outcome.status,
          at,
          outcome.reportMessageId ?? null,
          outcome.headCommitSha ?? null,
          outcome.failure ?? null,
          run.id,
        )
      cancelRunClarifications({
        store,
        runId: run.id,
        reason: `The run ended (${outcome.status}).`,
        at,
      })
      const handoff = readHandoffRow({ store, handoffId: run.handoffId })
      const next = outcome.status === 'completed' ? 'awaiting_review' : 'failed'
      if (
        handoff.status === 'implementing' ||
        handoff.status === 'clarification_required'
      ) {
        assertHandoffTransition({ from: 'implementing', to: next })
        store.database
          .prepare('UPDATE handoffs SET status = ?, updated_at = ? WHERE id = ?')
          .run(next, at, handoff.id)
      }
      const actor: HandoffActor = {
        kind: 'conversation',
        conversationId: run.destinationConversationId,
      }
      recordEvent({
        store,
        initiativeId: run.initiativeId,
        handoffId: run.handoffId,
        runId: run.id,
        type:
          outcome.status === 'completed'
            ? 'implementation_completed'
            : outcome.status === 'failed'
              ? 'implementation_failed'
              : 'execution_interrupted',
        actor,
        occurredAt: at,
        revision: run.revision,
        authorizationId: run.authorizationId,
        details: {
          ...(outcome.reportMessageId
            ? { reportMessageId: outcome.reportMessageId }
            : {}),
          ...(outcome.failure ? { failure: outcome.failure } : {}),
        },
      })
      if (next === 'awaiting_review' && handoff.status === 'implementing')
        recordEvent({
          store,
          initiativeId: run.initiativeId,
          handoffId: run.handoffId,
          runId: run.id,
          type: 'review_requested',
          actor,
          occurredAt: at,
          revision: run.revision,
        })
    },
  })
  return { run: readRunRow({ store, runId: props.runId }) }
}

/** Gives back a reservation that never started, for example when dispatch failed. */
export async function releaseHandoffRun(props: {
  root: string
  runId: string
  reason: string
  /** Keep the dispatch request so the coordinator assigns and reserves again. */
  requeue?: boolean
}): Promise<{ run: HandoffRun }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const run = readRunRow({ store, runId: props.runId })
      if (run.status !== 'reserved')
        throw invalidTransition(`A run in the ${run.status} state cannot be released.`)
      store.database
        .prepare(
          "UPDATE handoff_runs SET status = 'cancelled', completed_at = ?, failure = ? WHERE id = ?",
        )
        .run(at, props.reason, run.id)
      if (!props.requeue)
        store.database
          .prepare(
            "UPDATE handoffs SET status = 'ready', updated_at = ? WHERE id = ? AND status = 'queued'",
          )
          .run(at, run.handoffId)
      recordEvent({
        store,
        initiativeId: run.initiativeId,
        handoffId: run.handoffId,
        runId: run.id,
        type: 'dispatch_released',
        actor: { kind: 'system', reason: props.reason },
        occurredAt: at,
        revision: run.revision,
      })
    },
  })
  return { run: readRunRow({ store, runId: props.runId }) }
}
