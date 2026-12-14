import { runTransaction } from '../../../../core/database/runTransaction/runTransaction'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  authorizeInitiativeInputSchema,
  initiativeHumanActionInputSchema,
  type HandoffActor,
  type Initiative,
  type InitiativeAuthorization,
  type InitiativeStatus,
} from '../../../../schemas/handoff.schema'
import { requireManagerConversation } from '../handoffConversations/handoffConversations'
import {
  activeRunStatuses,
  assertInitiativeTransition,
  closedHandoffStatuses,
} from '../handoffLifecycle/handoffLifecycle'
import {
  actorJson,
  conflict,
  invalidTransition,
  newId,
  now,
  openHandoffStore,
  parseInput,
  readActiveAuthorization,
  readInitiativeRow,
  readScopeVersionRow,
  recordEvent,
  rejected,
  type HandoffEventType,
  type HandoffStore,
} from '../utils/handoffStore'
import { releaseReservedRuns } from '../utils/releaseReservedRuns'

/**
 * Raised when a request that must come from the human through a trusted
 * application boundary (the desktop host) did not. A confirmation flag or a
 * name in the body is not that boundary.
 */
export const untrustedAuthorization = () =>
  new AgentCenterError({
    code: ERROR_CODES.repositoryBoundary,
    message:
      'Authorizing or resuming an initiative is a human action that must come through the Agent Center desktop host. Agents and plain API requests cannot do it.',
  })

const humanActor = (props: { name: string; trusted: boolean }): HandoffActor => ({
  kind: 'human',
  name: props.name,
  trusted: props.trusted,
})

function endAuthorization(props: {
  store: HandoffStore
  authorization: InitiativeAuthorization
  status: 'superseded' | 'revoked' | 'closed'
  actor: HandoffActor
  reason: string
  at: string
}): void {
  props.store.database
    .prepare(
      `UPDATE initiative_authorizations SET status = ?, ended_at = ?, ended_by_json = ?, ended_reason = ?
       WHERE id = ? AND status = 'active'`,
    )
    .run(
      props.status,
      props.at,
      actorJson(props.actor),
      props.reason,
      props.authorization.id,
    )
}

function setStatus(props: {
  store: HandoffStore
  initiative: Initiative
  to: InitiativeStatus
  at: string
  closedReason?: string
}): void {
  assertInitiativeTransition({ from: props.initiative.status, to: props.to })
  const closing = ['completed', 'failed', 'cancelled'].includes(props.to)
  props.store.database
    .prepare(
      'UPDATE initiatives SET status = ?, updated_at = ?, closed_at = ?, closed_reason = ? WHERE id = ?',
    )
    .run(
      props.to,
      props.at,
      closing ? props.at : null,
      closing ? (props.closedReason ?? null) : null,
      props.initiative.id,
    )
}

const hasRuns = (props: { store: HandoffStore; initiativeId: string }): boolean =>
  Boolean(
    props.store.database
      .prepare('SELECT 1 FROM handoff_runs WHERE initiative_id = ? LIMIT 1')
      .get(props.initiativeId),
  )

/**
 * A human authorizes one exact scope version. The scope version must be the
 * current one (a stale view is rejected), the request must come through the
 * trusted host, and any earlier authorization is superseded, never extended.
 */
export async function authorizeInitiative(props: {
  root: string
  initiativeId: string
  input: unknown
  trustedHost: boolean
}): Promise<{ initiative: Initiative; authorization: InitiativeAuthorization }> {
  if (!props.trustedHost) throw untrustedAuthorization()
  const input = parseInput({ schema: authorizeInitiativeInputSchema, value: props.input })
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readInitiativeRow({ store, initiativeId: props.initiativeId })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  const at = now()
  const actor = humanActor({ name: input.authorizedBy, trusted: true })
  const id = newId()
  runTransaction({
    database: store.database,
    run: () => {
      const initiative = readInitiativeRow({ store, initiativeId: props.initiativeId })
      if (input.expectedScopeVersion !== initiative.currentScopeVersion)
        throw new AgentCenterError({
          code: ERROR_CODES.staleVersion,
          message: `Scope version ${input.expectedScopeVersion} is no longer current; the initiative is at version ${initiative.currentScopeVersion}. Review the current scope before authorizing.`,
          details: { currentScopeVersion: initiative.currentScopeVersion },
        })
      if (initiative.status !== 'awaiting_authorization')
        throw invalidTransition(
          initiative.status === 'draft'
            ? 'The Manager has not requested authorization for this initiative yet.'
            : `An initiative in the ${initiative.status} state cannot be authorized.`,
        )
      const scope = readScopeVersionRow({
        store,
        initiativeId: initiative.id,
        version: initiative.currentScopeVersion,
      })
      const previous = readActiveAuthorization({ store, initiativeId: initiative.id })
      if (previous)
        endAuthorization({
          store,
          authorization: previous,
          status: 'superseded',
          actor,
          reason: `Superseded by the authorization of scope version ${scope.version}.`,
          at,
        })
      store.database
        .prepare(
          `INSERT INTO initiative_authorizations (id, initiative_id, scope_version, status, limits_json, authorized_by_json, authorized_at, note)
           VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`,
        )
        .run(
          id,
          initiative.id,
          scope.version,
          JSON.stringify(scope.limits),
          actorJson(actor),
          at,
          input.note ?? null,
        )
      setStatus({ store, initiative, to: 'authorized', at })
      store.database
        .prepare('UPDATE initiatives SET authorization_id = ? WHERE id = ?')
        .run(id, initiative.id)
      recordEvent({
        store,
        initiativeId: initiative.id,
        type: 'initiative_authorized',
        actor,
        occurredAt: at,
        scopeVersion: scope.version,
        authorizationId: id,
        details: {
          limits: scope.limits,
          ...(previous ? { supersededAuthorizationId: previous.id } : {}),
        },
      })
    },
  })
  const authorization = readActiveAuthorization({
    store,
    initiativeId: props.initiativeId,
  })
  if (!authorization) throw conflict('The authorization was not recorded.')
  return {
    initiative: readInitiativeRow({ store, initiativeId: props.initiativeId }),
    authorization,
  }
}

/** Shared shape of the human pause, revoke and cancel actions. */
async function humanAction(props: {
  root: string
  initiativeId: string
  input: unknown
  trustedHost: boolean
  apply: (context: {
    store: HandoffStore
    initiative: Initiative
    actor: HandoffActor
    reason: string | undefined
    at: string
  }) => void
}): Promise<{ initiative: Initiative }> {
  const input = parseInput({
    schema: initiativeHumanActionInputSchema,
    value: props.input,
  })
  const { store } = await openHandoffStore({ root: props.root })
  const at = now()
  runTransaction({
    database: store.database,
    run: () =>
      props.apply({
        store,
        initiative: readInitiativeRow({ store, initiativeId: props.initiativeId }),
        actor: humanActor({ name: input.actedBy, trusted: props.trustedHost }),
        reason: input.reason,
        at,
      }),
  })
  return { initiative: readInitiativeRow({ store, initiativeId: props.initiativeId }) }
}

/**
 * Pauses coordination without ending the authorization. Reservations that
 * have not started are released; a resume needs the trusted host.
 */
export async function pauseInitiative(props: {
  root: string
  initiativeId: string
  input: unknown
  trustedHost: boolean
}): Promise<{ initiative: Initiative }> {
  return humanAction({
    root: props.root,
    initiativeId: props.initiativeId,
    input: props.input,
    trustedHost: props.trustedHost,
    apply: ({ store, initiative, actor, reason, at }) => {
      setStatus({ store, initiative, to: 'paused', at })
      releaseReservedRuns({
        store,
        initiativeId: initiative.id,
        actor,
        reason: 'The initiative was paused.',
        at,
      })
      recordEvent({
        store,
        initiativeId: initiative.id,
        type: 'initiative_paused',
        actor,
        occurredAt: at,
        authorizationId: initiative.authorizationId ?? undefined,
        details: reason ? { reason } : {},
      })
    },
  })
}

/**
 * Resumes a paused initiative, or one waiting on a decision, under its
 * still-active authorization of the current scope version.
 */
export async function resumeInitiative(props: {
  root: string
  initiativeId: string
  input: unknown
  trustedHost: boolean
}): Promise<{ initiative: Initiative }> {
  if (!props.trustedHost) throw untrustedAuthorization()
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readInitiativeRow({ store, initiativeId: props.initiativeId })
  await requireManagerConversation({
    root: props.root,
    conversationId: existing.managerConversationId,
  })
  return humanAction({
    root: props.root,
    initiativeId: props.initiativeId,
    input: props.input,
    trustedHost: props.trustedHost,
    apply: ({ store, initiative, actor, reason, at }) => {
      if (!['paused', 'awaiting_decision'].includes(initiative.status))
        throw invalidTransition(
          `An initiative in the ${initiative.status} state cannot be resumed.`,
        )
      const authorization = readActiveAuthorization({
        store,
        initiativeId: initiative.id,
      })
      if (!authorization || authorization.scopeVersion !== initiative.currentScopeVersion)
        throw invalidTransition(
          'The current scope version is not authorized. Authorize it before resuming.',
        )
      setStatus({
        store,
        initiative,
        to: hasRuns({ store, initiativeId: initiative.id }) ? 'active' : 'authorized',
        at,
      })
      recordEvent({
        store,
        initiativeId: initiative.id,
        type: 'initiative_resumed',
        actor,
        occurredAt: at,
        authorizationId: authorization.id,
        details: reason ? { reason } : {},
      })
    },
  })
}

/**
 * Ends the active authorization. Nothing new can be reserved, retried, or
 * revised for execution under it; work already running is left to the
 * runtime phase. The initiative waits for a fresh authorization.
 */
export async function revokeInitiativeAuthorization(props: {
  root: string
  initiativeId: string
  input: unknown
  trustedHost: boolean
}): Promise<{ initiative: Initiative }> {
  return humanAction({
    root: props.root,
    initiativeId: props.initiativeId,
    input: props.input,
    trustedHost: props.trustedHost,
    apply: ({ store, initiative, actor, reason, at }) => {
      const authorization = readActiveAuthorization({
        store,
        initiativeId: initiative.id,
      })
      if (!authorization)
        throw invalidTransition('This initiative has no active authorization.')
      endAuthorization({
        store,
        authorization,
        status: 'revoked',
        actor,
        reason: reason ?? 'Revoked by a human.',
        at,
      })
      if (initiative.status !== 'awaiting_authorization')
        setStatus({ store, initiative, to: 'awaiting_authorization', at })
      releaseReservedRuns({
        store,
        initiativeId: initiative.id,
        actor,
        reason: 'The initiative authorization was revoked.',
        at,
      })
      recordEvent({
        store,
        initiativeId: initiative.id,
        type: 'initiative_authorization_revoked',
        actor,
        occurredAt: at,
        scopeVersion: authorization.scopeVersion,
        authorizationId: authorization.id,
        details: reason ? { reason } : {},
      })
    },
  })
}

/**
 * Closes the initiative and every open handoff in it. Conversations,
 * worktrees and branches are untouched; history is kept.
 */
export async function cancelInitiative(props: {
  root: string
  initiativeId: string
  input: unknown
  trustedHost: boolean
}): Promise<{ initiative: Initiative }> {
  return humanAction({
    root: props.root,
    initiativeId: props.initiativeId,
    input: props.input,
    trustedHost: props.trustedHost,
    apply: ({ store, initiative, actor, reason, at }) => {
      closeInitiativeRecords({
        store,
        initiative,
        to: 'cancelled',
        actor,
        reason: reason ?? 'Cancelled by a human.',
        eventType: 'initiative_cancelled',
        at,
      })
    },
  })
}

function closeInitiativeRecords(props: {
  store: HandoffStore
  initiative: Initiative
  to: 'completed' | 'failed' | 'cancelled'
  actor: HandoffActor
  reason: string
  eventType: HandoffEventType
  at: string
}): void {
  const { store, initiative, actor, at } = props
  setStatus({ store, initiative, to: props.to, at, closedReason: props.reason })
  const authorization = readActiveAuthorization({ store, initiativeId: initiative.id })
  if (authorization)
    endAuthorization({
      store,
      authorization,
      status: props.to === 'cancelled' ? 'revoked' : 'closed',
      actor,
      reason: `The initiative was ${props.to}.`,
      at,
    })
  releaseReservedRuns({
    store,
    initiativeId: initiative.id,
    actor,
    reason: props.reason,
    at,
  })
  const open = store.database
    .prepare(
      `SELECT id FROM handoffs WHERE initiative_id = ? AND status NOT IN (${closedHandoffStatuses.map(() => '?').join(', ')})`,
    )
    .all(initiative.id, ...closedHandoffStatuses) as { id: string }[]
  open.forEach((handoff) => {
    store.database
      .prepare(
        "UPDATE handoffs SET status = 'cancelled', updated_at = ?, closed_at = ? WHERE id = ?",
      )
      .run(at, at, handoff.id)
    recordEvent({
      store,
      initiativeId: initiative.id,
      handoffId: handoff.id,
      type: 'handoff_cancelled',
      actor,
      occurredAt: at,
      details: { reason: `The initiative was ${props.to}.` },
    })
  })
  recordEvent({
    store,
    initiativeId: initiative.id,
    type: props.eventType,
    actor,
    occurredAt: at,
    scopeVersion: initiative.currentScopeVersion,
    authorizationId: authorization?.id,
    details: { reason: props.reason, cancelledHandoffs: open.length },
  })
}

/**
 * The Manager stops for the human: a consequential decision, a blocker, or a
 * reached limit. Resuming needs the trusted host.
 */
export async function requestInitiativeDecision(props: {
  root: string
  initiativeId: string
  actorConversationId: string
  reason: string
}): Promise<{ initiative: Initiative }> {
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readInitiativeRow({ store, initiativeId: props.initiativeId })
  if (props.actorConversationId !== existing.managerConversationId)
    throw rejected('Only the initiative’s own Manager can ask for a decision.')
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const initiative = readInitiativeRow({ store, initiativeId: props.initiativeId })
      setStatus({ store, initiative, to: 'awaiting_decision', at })
      recordEvent({
        store,
        initiativeId: initiative.id,
        type: 'initiative_decision_required',
        actor: { kind: 'conversation', conversationId: initiative.managerConversationId },
        occurredAt: at,
        details: { reason: props.reason },
      })
    },
  })
  return { initiative: readInitiativeRow({ store, initiativeId: props.initiativeId }) }
}

/**
 * The Manager closes its initiative. Completion requires every handoff to be
 * closed with at least one accepted and nothing running; it never merges or
 * deploys anything.
 */
export async function closeInitiative(props: {
  root: string
  initiativeId: string
  actorConversationId: string
  outcome: 'completed' | 'failed'
  reason: string
}): Promise<{ initiative: Initiative }> {
  const { store } = await openHandoffStore({ root: props.root })
  const existing = readInitiativeRow({ store, initiativeId: props.initiativeId })
  if (props.actorConversationId !== existing.managerConversationId)
    throw rejected('Only the initiative’s own Manager can close it.')
  const at = now()
  runTransaction({
    database: store.database,
    run: () => {
      const initiative = readInitiativeRow({ store, initiativeId: props.initiativeId })
      const statuses = (
        store.database
          .prepare('SELECT status FROM handoffs WHERE initiative_id = ?')
          .all(initiative.id) as { status: string }[]
      ).map((row) => row.status)
      const running = store.database
        .prepare(
          `SELECT 1 FROM handoff_runs WHERE initiative_id = ? AND status IN (${activeRunStatuses.map(() => '?').join(', ')}) LIMIT 1`,
        )
        .get(initiative.id, ...activeRunStatuses)
      if (running)
        throw invalidTransition('An implementation is still running in this initiative.')
      if (
        props.outcome === 'completed' &&
        (!statuses.includes('accepted') ||
          statuses.some((status) => !closedHandoffStatuses.includes(status as never)))
      )
        throw invalidTransition(
          'An initiative completes only when every handoff is closed and at least one was accepted.',
        )
      closeInitiativeRecords({
        store,
        initiative,
        to: props.outcome,
        actor: { kind: 'conversation', conversationId: initiative.managerConversationId },
        reason: props.reason,
        eventType:
          props.outcome === 'completed' ? 'initiative_completed' : 'initiative_failed',
        at,
      })
    },
  })
  return { initiative: readInitiativeRow({ store, initiativeId: props.initiativeId }) }
}
