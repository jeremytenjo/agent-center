import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  createInitiativeInputSchema,
  defaultExecutionLimits,
  initiativeListQuerySchema,
  reviseInitiativeScopeInputSchema,
  type Handoff,
  type HandoffActor,
  type HandoffEvent,
  type Initiative,
  type InitiativeAuthorization,
  type InitiativeScope,
  type InitiativeScopeVersion,
} from '../../../../schemas/handoff.schema'
import { requireManagerConversation } from '../handoffConversations/handoffConversations'
import {
  assertInitiativeTransition,
  closedInitiativeStatuses,
} from '../handoffLifecycle/handoffLifecycle'
import {
  actorJson,
  decodeCursor,
  encodeCursor,
  handoffSelect,
  invalidTransition,
  newId,
  now,
  openHandoffStore,
  parseInput,
  readInitiativeRow,
  recordEvent,
  toAuthorization,
  toEvent,
  toHandoff,
  toInitiative,
  toScopeVersion,
  type HandoffStore,
  type Row,
} from '../utils/handoffStore'

export type InitiativeDetails = {
  initiative: Initiative
  scopeVersions: InitiativeScopeVersion[]
  authorizations: InitiativeAuthorization[]
  handoffs: Handoff[]
}

const managerActor = (props: { initiative: Pick<Initiative, 'managerConversationId'> }) =>
  ({
    kind: 'conversation',
    conversationId: props.initiative.managerConversationId,
  }) as const

function insertScopeVersion(props: {
  store: HandoffStore
  initiativeId: string
  version: number
  scope: InitiativeScope
  reason: string | null
  sourceMessageId: string | null
  createdBy: HandoffActor
  at: string
}): void {
  props.store.database
    .prepare(
      `INSERT INTO initiative_scope_versions (initiative_id, version, scope_json, limits_json, reason, source_message_id, created_by_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      props.initiativeId,
      props.version,
      JSON.stringify({
        scope: props.scope.scope,
        requirements: props.scope.requirements,
        constraints: props.scope.constraints,
        acceptanceCriteria: props.scope.acceptanceCriteria,
        exclusions: props.scope.exclusions,
      }),
      JSON.stringify(props.scope.limits ?? defaultExecutionLimits),
      props.reason,
      props.sourceMessageId,
      actorJson(props.createdBy),
      props.at,
    )
}

/**
 * Starts an initiative draft owned by one Manager conversation, with its
 * first scope version. Nothing is authorized until a human approves a
 * specific scope version.
 */
export async function createInitiative(props: {
  root: string
  input: unknown
}): Promise<{ initiative: Initiative }> {
  const input = parseInput({ schema: createInitiativeInputSchema, value: props.input })
  await requireManagerConversation({
    root: props.root,
    conversationId: input.managerConversationId,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const id = newId()
  const at = now()
  const actor = {
    kind: 'conversation',
    conversationId: input.managerConversationId,
  } as const
  runTransaction({
    database: store.database,
    run: () => {
      store.database
        .prepare(
          `INSERT INTO initiatives (id, project_id, manager_conversation_id, title, objective, status, current_scope_version, source_message_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'draft', 1, ?, ?, ?)`,
        )
        .run(
          id,
          store.projectId,
          input.managerConversationId,
          input.title,
          input.objective,
          input.sourceMessageId ?? null,
          at,
          at,
        )
      insertScopeVersion({
        store,
        initiativeId: id,
        version: 1,
        scope: input.scope,
        reason: null,
        sourceMessageId: input.sourceMessageId ?? null,
        createdBy: actor,
        at,
      })
      recordEvent({
        store,
        initiativeId: id,
        type: 'initiative_created',
        actor,
        occurredAt: at,
        scopeVersion: 1,
        details: { title: input.title },
      })
    },
  })
  return { initiative: readInitiativeRow({ store, initiativeId: id }) }
}

export async function getInitiative(props: {
  root: string
  initiativeId: string
}): Promise<InitiativeDetails> {
  const { store } = await openHandoffStore({ root: props.root })
  const initiative = readInitiativeRow({ store, initiativeId: props.initiativeId })
  const { database } = store
  return {
    initiative,
    scopeVersions: (
      database
        .prepare(
          'SELECT * FROM initiative_scope_versions WHERE initiative_id = ? ORDER BY version',
        )
        .all(initiative.id) as Row[]
    ).map(toScopeVersion),
    authorizations: (
      database
        .prepare(
          'SELECT * FROM initiative_authorizations WHERE initiative_id = ? ORDER BY authorized_at, id',
        )
        .all(initiative.id) as Row[]
    ).map(toAuthorization),
    handoffs: (
      database
        .prepare(`${handoffSelect} WHERE h.initiative_id = ? ORDER BY h.created_at, h.id`)
        .all(initiative.id) as Row[]
    ).map(toHandoff),
  }
}

/** This project's initiatives, newest first, filtered and paged. */
export async function listInitiatives(props: {
  root: string
  query?: unknown
}): Promise<{ initiatives: Initiative[]; nextCursor: string | null }> {
  const query = parseInput({
    schema: initiativeListQuerySchema,
    value: props.query ?? {},
  })
  const { after } = decodeCursor({ cursor: query.cursor })
  const { store } = await openHandoffStore({ root: props.root })
  const rows = store.database
    .prepare(
      `SELECT * FROM initiatives
       WHERE project_id = ?
         AND (? IS NULL OR manager_conversation_id = ?)
         AND (? IS NULL OR status = ?)
         AND (? IS NULL OR created_at < ? OR (created_at = ? AND id < ?))
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
    )
    .all(
      store.projectId,
      query.managerConversationId ?? null,
      query.managerConversationId ?? null,
      query.status ?? null,
      query.status ?? null,
      after?.createdAt ?? null,
      after?.createdAt ?? null,
      after?.createdAt ?? null,
      after?.id ?? null,
      query.limit + 1,
    ) as Row[]
  const initiatives = rows.slice(0, query.limit).map(toInitiative)
  const last = initiatives.at(-1)
  return {
    initiatives,
    nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
  }
}

/**
 * Proposes a new scope version. Versions are immutable, so a change is always
 * a new version; any authorization stays tied to the version it approved and
 * does not extend to this one, so an executable initiative goes back to
 * awaiting authorization.
 */
export async function reviseInitiativeScope(props: {
  root: string
  initiativeId: string
  input: unknown
}): Promise<{ initiative: Initiative; scopeVersion: InitiativeScopeVersion }> {
  const input = parseInput({
    schema: reviseInitiativeScopeInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readInitiativeRow({ store, initiativeId: props.initiativeId })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  const at = now()
  const { result: version } = runTransaction({
    database: store.database,
    run: () => {
      const initiative = readInitiativeRow({ store, initiativeId: props.initiativeId })
      if (closedInitiativeStatuses.includes(initiative.status))
        throw invalidTransition(
          `An initiative in the ${initiative.status} state cannot change its scope.`,
        )
      if (input.expectedScopeVersion !== initiative.currentScopeVersion)
        throw new AgentCenterError({
          code: ERROR_CODES.staleVersion,
          message: `The initiative is at scope version ${initiative.currentScopeVersion}, not ${input.expectedScopeVersion}. Reload it before revising.`,
          details: { currentScopeVersion: initiative.currentScopeVersion },
        })
      const next = initiative.currentScopeVersion + 1
      const actor = managerActor({ initiative })
      insertScopeVersion({
        store,
        initiativeId: initiative.id,
        version: next,
        scope: input.scope,
        reason: input.reason,
        sourceMessageId: input.sourceMessageId ?? null,
        createdBy: actor,
        at,
      })
      const status = ['draft', 'awaiting_authorization'].includes(initiative.status)
        ? initiative.status
        : 'awaiting_authorization'
      if (status !== initiative.status)
        assertInitiativeTransition({ from: initiative.status, to: status })
      store.database
        .prepare(
          'UPDATE initiatives SET current_scope_version = ?, status = ?, updated_at = ? WHERE id = ?',
        )
        .run(next, status, at, initiative.id)
      recordEvent({
        store,
        initiativeId: initiative.id,
        type: 'initiative_scope_changed',
        actor,
        occurredAt: at,
        scopeVersion: next,
        details: {
          previousScopeVersion: initiative.currentScopeVersion,
          reason: input.reason,
        },
      })
      return next
    },
  })
  const scopeVersion = toScopeVersion(
    store.database
      .prepare(
        'SELECT * FROM initiative_scope_versions WHERE initiative_id = ? AND version = ?',
      )
      .get(props.initiativeId, version) as Row,
  )
  return {
    initiative: readInitiativeRow({ store, initiativeId: props.initiativeId }),
    scopeVersion,
  }
}

/** Marks the current scope version as ready for a human to authorize. */
export async function requestInitiativeAuthorization(props: {
  root: string
  initiativeId: string
  expectedScopeVersion: number
}): Promise<{ initiative: Initiative }> {
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readInitiativeRow({ store, initiativeId: props.initiativeId })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const initiative = readInitiativeRow({ store, initiativeId: props.initiativeId })
      if (props.expectedScopeVersion !== initiative.currentScopeVersion)
        throw new AgentCenterError({
          code: ERROR_CODES.staleVersion,
          message: `The initiative is at scope version ${initiative.currentScopeVersion}, not ${props.expectedScopeVersion}.`,
          details: { currentScopeVersion: initiative.currentScopeVersion },
        })
      assertInitiativeTransition({
        from: initiative.status,
        to: 'awaiting_authorization',
      })
      store.database
        .prepare(
          "UPDATE initiatives SET status = 'awaiting_authorization', updated_at = ? WHERE id = ?",
        )
        .run(at, initiative.id)
      recordEvent({
        store,
        initiativeId: initiative.id,
        type: 'initiative_authorization_requested',
        actor: managerActor({ initiative }),
        occurredAt: at,
        scopeVersion: initiative.currentScopeVersion,
      })
    },
  })
  return { initiative: readInitiativeRow({ store, initiativeId: props.initiativeId }) }
}

/** The initiative's append-only history, oldest first, paged by sequence. */
export async function listInitiativeHistory(props: {
  root: string
  initiativeId: string
  handoffId?: string
  afterSequence?: number
  limit?: number
}): Promise<{ events: HandoffEvent[]; nextSequence: number | null }> {
  const { store } = await openHandoffStore({ root: props.root })
  readInitiativeRow({ store, initiativeId: props.initiativeId })
  const limit = Math.min(Math.max(Math.trunc(props.limit ?? 100), 1), 500)
  const rows = store.database
    .prepare(
      `SELECT * FROM handoff_events
       WHERE initiative_id = ? AND project_id = ? AND sequence > ? AND (? IS NULL OR handoff_id = ?)
       ORDER BY sequence LIMIT ?`,
    )
    .all(
      props.initiativeId,
      store.projectId,
      props.afterSequence ?? 0,
      props.handoffId ?? null,
      props.handoffId ?? null,
      limit + 1,
    ) as Row[]
  const events = rows.slice(0, limit).map(toEvent)
  return {
    events,
    nextSequence: rows.length > limit ? (events.at(-1)?.sequence ?? null) : null,
  }
}
