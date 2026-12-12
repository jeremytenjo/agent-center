import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import type { Handoff, HandoffActor } from '../../../../schemas/handoff.schema'
import {
  assertOwnedByCaller,
  requireManagerConversation,
} from '../handoffConversations/handoffConversations'
import {
  activeRunStatuses,
  assertHandoffTransition,
  dispatchableHandoffStatuses,
  executableInitiativeStatuses,
} from '../handoffLifecycle/handoffLifecycle'
import {
  invalidTransition,
  now,
  openHandoffStore,
  readActiveAuthorization,
  readHandoffRow,
  readInitiativeRow,
  recordEvent,
} from '../utils/handoffStore'

/**
 * The durable acknowledgment of a dispatch request: the handoff is queued and
 * Agent Center's coordinator assigns, reserves, and delivers it in the
 * background. The calling tool never waits for the implementation.
 */
export type HandoffDispatchAck = {
  handoffId: string
  initiativeId: string
  revision: number
  status: Handoff['status']
  destinationConversationId: string | null
  alreadyQueued: boolean
}

/**
 * The Manager asks Agent Center to run its handoff's current revision. The
 * initiative must be executable under an authorization of its current scope,
 * and the revision must be written under that scope. Assignment, reservation,
 * limits, and delivery are checked again by the coordinator at the moment it
 * acts, because authorization can change while work waits. A second request
 * for a handoff that is already queued changes nothing.
 */
export async function requestHandoffDispatch(props: {
  root: string
  callerConversationId: string
  handoffId: string
  /** Start a fresh implementation conversation instead of continuing earlier work. */
  newConversation?: boolean
}): Promise<{ dispatch: HandoffDispatchAck }> {
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readHandoffRow({ store, handoffId: props.handoffId })
  assertOwnedByCaller({
    callerConversationId: props.callerConversationId,
    managerConversationId: existing.managerConversationId,
  })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: (): { alreadyQueued: boolean } => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      if (handoff.status === 'queued') return { alreadyQueued: true }
      const initiative = readInitiativeRow({ store, initiativeId: handoff.initiativeId })
      if (!executableInitiativeStatuses.includes(initiative.status))
        throw invalidTransition(
          `The initiative is ${initiative.status.replaceAll('_', ' ')}, so nothing can be dispatched. ${initiative.status === 'awaiting_authorization' || initiative.status === 'draft' ? 'Ask the user to authorize the current scope.' : 'Tell the user and wait for their decision.'}`,
        )
      const authorization = readActiveAuthorization({
        store,
        initiativeId: initiative.id,
      })
      if (!authorization || authorization.scopeVersion !== initiative.currentScopeVersion)
        throw invalidTransition(
          'The initiative’s current scope version is not authorized.',
        )
      if (handoff.currentRevision === 0)
        throw invalidTransition(
          'Write the handoff instructions (a revision) before dispatching it.',
        )
      if (!dispatchableHandoffStatuses.includes(handoff.status))
        throw invalidTransition(
          `A handoff that is ${handoff.status.replaceAll('_', ' ')} cannot be dispatched.`,
        )
      const revision = store.database
        .prepare(
          'SELECT scope_version, committed_at FROM handoff_revisions WHERE handoff_id = ? AND revision = ?',
        )
        .get(handoff.id, handoff.currentRevision) as {
        scope_version: number
        committed_at: string | null
      }
      if (Number(revision.scope_version) !== authorization.scopeVersion)
        throw invalidTransition(
          `Revision ${handoff.currentRevision} was written under scope version ${revision.scope_version}, but scope version ${authorization.scopeVersion} is authorized. Write a new revision first.`,
        )
      if (handoff.status === 'changes_requested' && revision.committed_at)
        throw invalidTransition(
          'Changes were requested: write a new revision with the corrections before dispatching again.',
        )
      const active = store.database
        .prepare(
          `SELECT 1 FROM handoff_runs WHERE handoff_id = ? AND status IN (${activeRunStatuses.map(() => '?').join(', ')})`,
        )
        .get(handoff.id, ...activeRunStatuses)
      if (active) return { alreadyQueued: true }
      assertHandoffTransition({ from: handoff.status, to: 'queued' })
      store.database
        .prepare(
          "UPDATE handoffs SET status = 'queued', attention_reason = NULL, updated_at = ? WHERE id = ?",
        )
        .run(at, handoff.id)
      recordEvent({
        store,
        initiativeId: initiative.id,
        handoffId: handoff.id,
        type: 'dispatch_requested',
        actor: { kind: 'conversation', conversationId: handoff.managerConversationId },
        occurredAt: at,
        revision: handoff.currentRevision,
        scopeVersion: authorization.scopeVersion,
        authorizationId: authorization.id,
        details: {
          requested: 'automatic',
          newConversation: Boolean(props.newConversation),
        },
      })
      return { alreadyQueued: false }
    },
  })
  const handoff = readHandoffRow({ store, handoffId: props.handoffId })
  return {
    dispatch: {
      handoffId: handoff.id,
      initiativeId: handoff.initiativeId,
      revision: handoff.currentRevision,
      status: handoff.status,
      destinationConversationId: handoff.destinationConversationId,
      alreadyQueued: result.alreadyQueued,
    },
  }
}

/**
 * Stops automatic dispatch of a handoff until its Manager acts again: the
 * coordinator could not continue safely (an uncertain submission, a provider
 * that is not ready, a reached limit) and must not guess. Dispatching again
 * clears it.
 */
export async function flagHandoffAttention(props: {
  root: string
  handoffId: string
  reason: string
  runId?: string
}): Promise<{ handoff: Handoff }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const actor: HandoffActor = { kind: 'system', reason: 'handoff coordinator' }
  runTransaction({
    database: store.database,
    run: () => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      if (handoff.attentionReason === props.reason) return
      store.database
        .prepare('UPDATE handoffs SET attention_reason = ?, updated_at = ? WHERE id = ?')
        .run(props.reason, at, handoff.id)
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        ...(props.runId ? { runId: props.runId } : {}),
        type: 'attention_required',
        actor,
        occurredAt: at,
        revision: handoff.currentRevision,
        details: { reason: props.reason },
      })
    },
  })
  return { handoff: readHandoffRow({ store, handoffId: props.handoffId }) }
}

/**
 * Mirrors a pending question in the implementation conversation onto the
 * handoff. The question itself stays in the existing question interaction,
 * where the human answers it; nothing here answers or approves anything.
 */
export async function markHandoffClarification(props: {
  root: string
  runId: string
  waiting: boolean
  /** Set when the question is with the Manager rather than the user. */
  clarificationId?: string
}): Promise<{ changed: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: (): { changed: boolean } => {
      const run = store.database
        .prepare(
          "SELECT handoff_id, revision, destination_conversation_id FROM handoff_runs WHERE id = ? AND project_id = ? AND status = 'running'",
        )
        .get(props.runId, store.projectId) as
        | { handoff_id: string; revision: number; destination_conversation_id: string }
        | undefined
      if (!run) return { changed: false }
      const handoff = readHandoffRow({ store, handoffId: run.handoff_id })
      const from = handoff.status
      const to = props.waiting ? 'clarification_required' : 'implementing'
      if (from === to || !['implementing', 'clarification_required'].includes(from))
        return { changed: false }
      assertHandoffTransition({ from, to })
      store.database
        .prepare('UPDATE handoffs SET status = ?, updated_at = ? WHERE id = ?')
        .run(to, at, handoff.id)
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        runId: props.runId,
        type: props.waiting ? 'clarification_requested' : 'clarification_resolved',
        actor: { kind: 'conversation', conversationId: run.destination_conversation_id },
        occurredAt: at,
        revision: Number(run.revision),
        ...(props.clarificationId
          ? { details: { clarificationId: props.clarificationId, routedTo: 'manager' } }
          : {}),
      })
      return { changed: true }
    },
  })
  return result
}

/**
 * Records, once per run, that Agent Center asked the implementation agent for
 * the report it did not submit. Returns false when it was already asked, so a
 * run never gets a second recovery turn.
 */
export async function markRunReportRequested(props: {
  root: string
  runId: string
}): Promise<{ requested: boolean }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: (): { requested: boolean } => {
      const run = store.database
        .prepare(
          "SELECT * FROM handoff_runs WHERE id = ? AND project_id = ? AND status = 'running' AND report_requested_at IS NULL",
        )
        .get(props.runId, store.projectId) as Record<string, string | number> | undefined
      if (!run) return { requested: false }
      store.database
        .prepare('UPDATE handoff_runs SET report_requested_at = ? WHERE id = ?')
        .run(at, props.runId)
      recordEvent({
        store,
        initiativeId: String(run.initiative_id),
        handoffId: String(run.handoff_id),
        runId: props.runId,
        type: 'report_requested',
        actor: { kind: 'system', reason: 'missing implementation report' },
        occurredAt: at,
        revision: Number(run.revision),
      })
      return { requested: true }
    },
  })
  return result
}
