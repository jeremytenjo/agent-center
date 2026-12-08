import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  assignHandoffDestinationInputSchema,
  createHandoffInputSchema,
  createHandoffRevisionInputSchema,
  handoffListQuerySchema,
  type Handoff,
  type HandoffActor,
  type HandoffAssignment,
  type HandoffDelivery,
  type HandoffRevision,
  type HandoffRevisionInput,
  type HandoffRun,
} from '../../../../schemas/handoff.schema'
import {
  requireDestinationConversation,
  requireManagerConversation,
} from '../handoffConversations/handoffConversations'
import {
  activeRunStatuses,
  assertHandoffTransition,
  closedHandoffStatuses,
  closedInitiativeStatuses,
  revisableHandoffStatuses,
} from '../handoffLifecycle/handoffLifecycle'
import {
  actorJson,
  conflict,
  decodeCursor,
  encodeCursor,
  handoffSelect,
  invalidTransition,
  newId,
  now,
  openHandoffStore,
  parseInput,
  readActiveAuthorization,
  readHandoffRow,
  readInitiativeRow,
  readScopeVersionRow,
  recordEvent,
  rejected,
  toAssignment,
  toDelivery,
  toHandoff,
  toRevision,
  toRun,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'
import { releaseReservedRuns } from '../utils/releaseReservedRuns'

export type HandoffDetails = {
  handoff: Handoff
  revisions: HandoffRevision[]
  assignments: HandoffAssignment[]
  runs: HandoffRun[]
  deliveries: HandoffDelivery[]
}

const managerActor = (props: { handoff: Pick<Handoff, 'managerConversationId'> }) =>
  ({ kind: 'conversation', conversationId: props.handoff.managerConversationId }) as const

function insertRevision(props: {
  store: HandoffStore
  handoffId: string
  initiativeId: string
  revision: number
  scopeVersion: number
  input: HandoffRevisionInput
  createdBy: HandoffActor
  at: string
}): void {
  const { input } = props
  props.store.database
    .prepare(
      `INSERT INTO handoff_revisions (handoff_id, revision, initiative_id, scope_version, objective, instructions, details_json, reason, source_message_id, created_by_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      props.handoffId,
      props.revision,
      props.initiativeId,
      props.scopeVersion,
      input.objective,
      input.instructions,
      JSON.stringify({
        requirements: input.requirements ?? [],
        constraints: input.constraints ?? [],
        acceptanceCriteria: input.acceptanceCriteria ?? [],
        verification: input.verification ?? [],
      }),
      input.reason ?? null,
      input.sourceMessageId ?? null,
      actorJson(props.createdBy),
      props.at,
    )
  props.store.database
    .prepare('UPDATE handoffs SET current_revision = ?, updated_at = ? WHERE id = ?')
    .run(props.revision, props.at, props.handoffId)
  recordEvent({
    store: props.store,
    initiativeId: props.initiativeId,
    handoffId: props.handoffId,
    type: 'revision_created',
    actor: props.createdBy,
    occurredAt: props.at,
    revision: props.revision,
    scopeVersion: props.scopeVersion,
    details: input.reason ? { reason: input.reason } : {},
  })
}

/** A handoff with instructions and a destination is ready to be dispatched. */
function settleReadiness(props: {
  store: HandoffStore
  handoffId: string
  at: string
}): void {
  const handoff = readHandoffRow({ store: props.store, handoffId: props.handoffId })
  if (
    !['draft', 'changes_requested', 'clarification_required'].includes(handoff.status) ||
    handoff.currentRevision === 0 ||
    !handoff.destinationConversationId
  )
    return
  assertHandoffTransition({ from: handoff.status, to: 'ready' })
  props.store.database
    .prepare("UPDATE handoffs SET status = 'ready', updated_at = ? WHERE id = ?")
    .run(props.at, handoff.id)
}

/**
 * Drafts a handoff inside an initiative. It inherits the initiative's project
 * and Manager; a destination is optional until dispatch.
 */
export async function createHandoff(props: {
  root: string
  input: unknown
}): Promise<{ handoff: Handoff }> {
  const input = parseInput({ schema: createHandoffInputSchema, value: props.input })
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readInitiativeRow({ store, initiativeId: input.initiativeId })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  const id = newId()
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const initiative = readInitiativeRow({ store, initiativeId: input.initiativeId })
      if (closedInitiativeStatuses.includes(initiative.status))
        throw invalidTransition(
          `An initiative in the ${initiative.status} state cannot take new handoffs.`,
        )
      if (input.relatedHandoffId) {
        const related = readHandoffRow({ store, handoffId: input.relatedHandoffId })
        if (related.managerConversationId !== initiative.managerConversationId)
          throw rejected('A related handoff must belong to the same Manager.')
      }
      const actor = {
        kind: 'conversation',
        conversationId: initiative.managerConversationId,
      } as const
      store.database
        .prepare(
          `INSERT INTO handoffs (id, initiative_id, project_id, manager_conversation_id, title, objective, status, related_handoff_id, source_message_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`,
        )
        .run(
          id,
          initiative.id,
          store.projectId,
          initiative.managerConversationId,
          input.title,
          input.objective,
          input.relatedHandoffId ?? null,
          input.sourceMessageId ?? null,
          at,
          at,
        )
      recordEvent({
        store,
        initiativeId: initiative.id,
        handoffId: id,
        type: 'handoff_created',
        actor,
        occurredAt: at,
        details: { title: input.title },
      })
      if (input.revision)
        insertRevision({
          store,
          handoffId: id,
          initiativeId: initiative.id,
          revision: 1,
          scopeVersion: initiative.currentScopeVersion,
          input: input.revision,
          createdBy: actor,
          at,
        })
    },
  })
  return { handoff: readHandoffRow({ store, handoffId: id }) }
}

export async function getHandoff(props: {
  root: string
  handoffId: string
}): Promise<HandoffDetails> {
  const { store } = await openHandoffStore({ root: props.root })
  const handoff = readHandoffRow({ store, handoffId: props.handoffId })
  const all = (sql: string): Row[] => store.database.prepare(sql).all(handoff.id) as Row[]
  return {
    handoff,
    revisions: all(
      'SELECT * FROM handoff_revisions WHERE handoff_id = ? ORDER BY revision',
    ).map(toRevision),
    assignments: all(
      'SELECT * FROM handoff_assignments WHERE handoff_id = ? ORDER BY assigned_at, id',
    ).map(toAssignment),
    runs: all(
      'SELECT * FROM handoff_runs WHERE handoff_id = ? ORDER BY created_at, id',
    ).map(toRun),
    deliveries: all(
      'SELECT * FROM handoff_deliveries WHERE handoff_id = ? ORDER BY created_at, id',
    ).map(toDelivery),
  }
}

/**
 * This project's handoffs, newest first. The destination filter matches any
 * conversation the handoff was ever assigned to, so replaced destinations
 * keep their history.
 */
export async function listHandoffs(props: {
  root: string
  query?: unknown
}): Promise<{ handoffs: Handoff[]; nextCursor: string | null }> {
  const query = parseInput({ schema: handoffListQuerySchema, value: props.query ?? {} })
  const { after } = decodeCursor({ cursor: query.cursor })
  const { store } = await openHandoffStore({ root: props.root })
  const rows = store.database
    .prepare(
      `${handoffSelect}
       WHERE h.project_id = ?
         AND (? IS NULL OR h.initiative_id = ?)
         AND (? IS NULL OR h.manager_conversation_id = ?)
         AND (? IS NULL OR h.status = ?)
         AND (? IS NULL OR EXISTS (SELECT 1 FROM handoff_assignments AS d WHERE d.handoff_id = h.id AND d.conversation_id = ?))
         AND (? IS NULL OR h.created_at < ? OR (h.created_at = ? AND h.id < ?))
       ORDER BY h.created_at DESC, h.id DESC
       LIMIT ?`,
    )
    .all(
      store.projectId,
      query.initiativeId ?? null,
      query.initiativeId ?? null,
      query.managerConversationId ?? null,
      query.managerConversationId ?? null,
      query.status ?? null,
      query.status ?? null,
      query.destinationConversationId ?? null,
      query.destinationConversationId ?? null,
      after?.createdAt ?? null,
      after?.createdAt ?? null,
      after?.createdAt ?? null,
      after?.id ?? null,
      query.limit + 1,
    ) as Row[]
  const handoffs = rows.slice(0, query.limit).map(toHandoff)
  const last = handoffs.at(-1)
  return {
    handoffs,
    nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
  }
}

/**
 * Adds a revision. Revisions are never edited: earlier ones keep the exact
 * instructions their runs used. Revisions after the first dispatch count as
 * revision cycles against the initiative's limit; reaching it stops for a
 * human decision instead.
 */
export async function createHandoffRevision(props: {
  root: string
  handoffId: string
  input: unknown
}): Promise<{ handoff: Handoff; revision: HandoffRevision }> {
  const input = parseInput({
    schema: createHandoffRevisionInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readHandoffRow({ store, handoffId: props.handoffId })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  const at = now()
  const { result } = runTransaction({
    database: store.database,
    run: (): { limitReached: boolean; revision: number } => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      const initiative = readInitiativeRow({ store, initiativeId: handoff.initiativeId })
      if (closedInitiativeStatuses.includes(initiative.status))
        throw invalidTransition(
          `An initiative in the ${initiative.status} state cannot take new revisions.`,
        )
      if (!revisableHandoffStatuses.includes(handoff.status))
        throw invalidTransition(
          `A handoff in the ${handoff.status} state cannot take a new revision${handoff.status === 'queued' || handoff.status === 'implementing' ? ' while it is dispatched' : ''}.`,
        )
      if (input.expectedRevision !== handoff.currentRevision)
        throw new AgentCenterError({
          code: ERROR_CODES.staleVersion,
          message: `The handoff is at revision ${handoff.currentRevision}, not ${input.expectedRevision}.`,
          details: { currentRevision: handoff.currentRevision },
        })
      const firstCommitted = store.database
        .prepare(
          'SELECT MIN(revision) AS revision FROM handoff_revisions WHERE handoff_id = ? AND committed_at IS NOT NULL',
        )
        .get(handoff.id) as { revision: number | null }
      const authorization = readActiveAuthorization({
        store,
        initiativeId: initiative.id,
      })
      const limits =
        authorization?.limits ??
        readScopeVersionRow({
          store,
          initiativeId: initiative.id,
          version: initiative.currentScopeVersion,
        }).limits
      const cycles =
        firstCommitted.revision === null
          ? 0
          : handoff.currentRevision - firstCommitted.revision
      if (firstCommitted.revision !== null && cycles + 1 > limits.maxRevisionCycles) {
        if (['authorized', 'active'].includes(initiative.status)) {
          store.database
            .prepare(
              "UPDATE initiatives SET status = 'awaiting_decision', updated_at = ? WHERE id = ?",
            )
            .run(at, initiative.id)
        }
        recordEvent({
          store,
          initiativeId: initiative.id,
          handoffId: handoff.id,
          type: 'execution_limit_reached',
          actor: { kind: 'system', reason: 'revision cycle limit' },
          occurredAt: at,
          revision: handoff.currentRevision,
          authorizationId: authorization?.id,
          details: { limit: 'maxRevisionCycles', value: limits.maxRevisionCycles },
        })
        return { limitReached: true, revision: handoff.currentRevision }
      }
      const revision = handoff.currentRevision + 1
      insertRevision({
        store,
        handoffId: handoff.id,
        initiativeId: initiative.id,
        revision,
        scopeVersion: initiative.currentScopeVersion,
        input,
        createdBy: managerActor({ handoff }),
        at,
      })
      settleReadiness({ store, handoffId: handoff.id, at })
      return { limitReached: false, revision }
    },
  })
  if (result.limitReached)
    throw conflict(
      'This handoff reached its revision cycle limit. The initiative now waits for a human decision.',
      { limit: 'maxRevisionCycles' },
    )
  const handoff = readHandoffRow({ store, handoffId: props.handoffId })
  const revision = toRevision(
    store.database
      .prepare('SELECT * FROM handoff_revisions WHERE handoff_id = ? AND revision = ?')
      .get(handoff.id, result.revision) as Row,
  )
  return { handoff, revision }
}

/**
 * Assigns or replaces the implementation conversation. The previous
 * assignment is ended, never deleted, so history keeps every destination.
 * The caller states which destination it saw, so two concurrent changes
 * cannot silently overwrite each other.
 */
export async function assignHandoffDestination(props: {
  root: string
  handoffId: string
  input: unknown
  /** Defaults to the handoff's Manager; automatic assignment records the system. */
  actor?: HandoffActor
}): Promise<{ handoff: Handoff; assignment: HandoffAssignment }> {
  const input = parseInput({
    schema: assignHandoffDestinationInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readHandoffRow({ store, handoffId: props.handoffId })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  await requireDestinationConversation({
    root: props.root,
    conversationId: input.conversationId,
    managerConversationId: existing.managerConversationId,
  })
  const at = now()
  const id = newId()
  runTransaction({
    database: store.database,
    run: () => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      if (closedHandoffStatuses.includes(handoff.status))
        throw invalidTransition(
          `A handoff in the ${handoff.status} state cannot change its destination.`,
        )
      if (handoff.destinationConversationId !== input.expectedConversationId)
        throw conflict('The handoff destination changed. Reload it before assigning.', {
          destinationConversationId: handoff.destinationConversationId,
        })
      if (handoff.destinationConversationId === input.conversationId)
        throw conflict('This conversation is already the handoff destination.')
      const active = store.database
        .prepare(
          `SELECT 1 FROM handoff_runs WHERE handoff_id = ? AND status IN (${activeRunStatuses.map(() => '?').join(', ')})`,
        )
        .get(handoff.id, ...activeRunStatuses)
      if (active)
        throw invalidTransition(
          'The destination cannot change while a run is reserved or running.',
        )
      const actor = props.actor ?? managerActor({ handoff })
      if (handoff.destinationConversationId)
        store.database
          .prepare(
            'UPDATE handoff_assignments SET ended_at = ?, ended_reason = ? WHERE handoff_id = ? AND ended_at IS NULL',
          )
          .run(at, input.reason ?? 'Replaced by another destination.', handoff.id)
      store.database
        .prepare(
          `INSERT INTO handoff_assignments (id, handoff_id, project_id, conversation_id, assigned_by_json, assigned_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(id, handoff.id, store.projectId, input.conversationId, actorJson(actor), at)
      store.database
        .prepare('UPDATE handoffs SET updated_at = ? WHERE id = ?')
        .run(at, handoff.id)
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        type: handoff.destinationConversationId
          ? 'destination_replaced'
          : 'destination_assigned',
        actor,
        occurredAt: at,
        details: {
          conversationId: input.conversationId,
          ...(handoff.destinationConversationId
            ? { previousConversationId: handoff.destinationConversationId }
            : {}),
          ...(input.reason ? { reason: input.reason } : {}),
        },
      })
      settleReadiness({ store, handoffId: handoff.id, at })
    },
  })
  const assignment = toAssignment(
    store.database
      .prepare('SELECT * FROM handoff_assignments WHERE id = ?')
      .get(id) as Row,
  )
  return { handoff: readHandoffRow({ store, handoffId: props.handoffId }), assignment }
}

/**
 * Cancels one handoff. An unstarted reservation is released; a running
 * implementation is left to the runtime phase. Conversations, worktrees and
 * branches are never touched.
 */
export async function cancelHandoff(props: {
  root: string
  handoffId: string
  actor: HandoffActor
  reason?: string
}): Promise<{ handoff: Handoff }> {
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      if (
        props.actor.kind === 'conversation' &&
        props.actor.conversationId !== handoff.managerConversationId
      )
        throw rejected('Only the handoff’s own Manager can cancel it.')
      assertHandoffTransition({ from: handoff.status, to: 'cancelled' })
      releaseReservedRuns({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        actor: props.actor,
        reason: 'The handoff was cancelled.',
        at,
      })
      store.database
        .prepare(
          "UPDATE handoffs SET status = 'cancelled', updated_at = ?, closed_at = ? WHERE id = ?",
        )
        .run(at, at, handoff.id)
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        type: 'handoff_cancelled',
        actor: props.actor,
        occurredAt: at,
        details: props.reason ? { reason: props.reason } : {},
      })
    },
  })
  return { handoff: readHandoffRow({ store, handoffId: props.handoffId }) }
}

/**
 * The Manager's review of a submitted implementation. Accepting closes the
 * handoff for good; it accepts the delegated outcome and never merges,
 * deploys, or approves a feature plan.
 */
export async function reviewHandoff(props: {
  root: string
  handoffId: string
  actorConversationId: string
  decision: 'accepted' | 'changes_requested'
  feedback?: string
}): Promise<{ handoff: Handoff }> {
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readHandoffRow({ store, handoffId: props.handoffId })
  if (props.actorConversationId !== existing.managerConversationId)
    throw rejected('Only the handoff’s own Manager can review it.')
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const handoff = readHandoffRow({ store, handoffId: props.handoffId })
      assertHandoffTransition({ from: handoff.status, to: props.decision })
      store.database
        .prepare(
          'UPDATE handoffs SET status = ?, updated_at = ?, closed_at = ? WHERE id = ?',
        )
        .run(props.decision, at, props.decision === 'accepted' ? at : null, handoff.id)
      recordEvent({
        store,
        initiativeId: handoff.initiativeId,
        handoffId: handoff.id,
        type:
          props.decision === 'accepted' ? 'implementation_accepted' : 'changes_requested',
        actor: managerActor({ handoff }),
        occurredAt: at,
        revision: handoff.currentRevision,
        details: props.feedback ? { feedback: props.feedback } : {},
      })
    },
  })
  return { handoff: readHandoffRow({ store, handoffId: props.handoffId }) }
}
