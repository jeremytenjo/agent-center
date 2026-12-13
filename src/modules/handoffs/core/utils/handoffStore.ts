import { randomUUID } from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

import type { z } from 'zod'

import { resolveActivityProject } from '../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../core/database/databaseConnection/databaseConnection'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  executionLimitsSchema,
  handoffActorSchema,
  type ExecutionLimits,
  type Handoff,
  type HandoffActor,
  type HandoffAssignment,
  type HandoffDelivery,
  type HandoffEvent,
  type HandoffRevision,
  type HandoffRun,
  type Initiative,
  type InitiativeAuthorization,
  type InitiativeScopeVersion,
} from '../../../../schemas/handoff.schema'

export type Row = Record<string, SQLInputValue>

/** The project and database every handoff operation runs against. */
export type HandoffStore = { database: DatabaseSync; projectId: string }

/** The project is the activity project of the canonical root; ids are permanent. */
export async function openHandoffStore(props: { root: string }): Promise<{
  store: HandoffStore
}> {
  const { project } = await resolveActivityProject({ root: props.root })
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  return { store: { database, projectId: project.projectId } }
}

export function parseInput<T>(props: {
  schema: z.ZodType<T, unknown>
  value: unknown
}): T {
  const result = props.schema.safeParse(props.value)
  if (!result.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        result.error.issues
          .slice(0, 4)
          .map((issue) =>
            issue.path.length
              ? `${issue.path.join('.')}: ${issue.message}`
              : issue.message,
          )
          .join('; ') || 'The request is invalid.',
    })
  return result.data
}

export const conflict = (message: string, details?: Record<string, unknown>) =>
  new AgentCenterError({ code: ERROR_CODES.conflict, message, details })

export const invalidTransition = (message: string) =>
  new AgentCenterError({ code: ERROR_CODES.invalidTransition, message })

export const notFound = (message: string) =>
  new AgentCenterError({ code: ERROR_CODES.selectionNotFound, message })

export const rejected = (message: string) =>
  new AgentCenterError({ code: ERROR_CODES.invalidArguments, message })

export const newId = (): string => randomUUID()

export const now = (): string => new Date().toISOString()

const text = (value: SQLInputValue | undefined): string | null =>
  value === null || value === undefined ? null : String(value)

const json = <T>(value: SQLInputValue | undefined): T => JSON.parse(String(value)) as T

const actor = (value: SQLInputValue | undefined): HandoffActor =>
  handoffActorSchema.parse(json(value))

export const actorJson = (value: HandoffActor): string =>
  JSON.stringify(handoffActorSchema.parse(value))

export const limits = (value: SQLInputValue | undefined): ExecutionLimits =>
  executionLimitsSchema.parse(json(value))

export const toInitiative = (row: Row): Initiative => ({
  id: String(row.id),
  projectId: String(row.project_id),
  managerConversationId: String(row.manager_conversation_id),
  title: String(row.title),
  objective: String(row.objective),
  status: String(row.status) as Initiative['status'],
  currentScopeVersion: Number(row.current_scope_version),
  authorizationId: text(row.authorization_id),
  sourceMessageId: text(row.source_message_id),
  createdAt: String(row.created_at),
  updatedAt: String(row.updated_at),
  closedAt: text(row.closed_at),
  closedReason: text(row.closed_reason),
})

export const toScopeVersion = (row: Row): InitiativeScopeVersion => {
  const scope = json<Omit<InitiativeScopeVersion, 'limits'>>(row.scope_json)
  return {
    initiativeId: String(row.initiative_id),
    version: Number(row.version),
    scope: scope.scope,
    requirements: scope.requirements,
    constraints: scope.constraints,
    acceptanceCriteria: scope.acceptanceCriteria,
    exclusions: scope.exclusions,
    limits: limits(row.limits_json),
    reason: text(row.reason),
    sourceMessageId: text(row.source_message_id),
    createdBy: actor(row.created_by_json),
    createdAt: String(row.created_at),
  }
}

export const toAuthorization = (row: Row): InitiativeAuthorization => ({
  id: String(row.id),
  initiativeId: String(row.initiative_id),
  scopeVersion: Number(row.scope_version),
  status: String(row.status) as InitiativeAuthorization['status'],
  limits: limits(row.limits_json),
  authorizedBy: actor(row.authorized_by_json),
  authorizedAt: String(row.authorized_at),
  note: text(row.note),
  endedAt: text(row.ended_at),
  endedBy: row.ended_by_json ? actor(row.ended_by_json) : null,
  endedReason: text(row.ended_reason),
})

export const toHandoff = (row: Row): Handoff => ({
  id: String(row.id),
  initiativeId: String(row.initiative_id),
  projectId: String(row.project_id),
  managerConversationId: String(row.manager_conversation_id),
  title: String(row.title),
  objective: String(row.objective),
  status: String(row.status) as Handoff['status'],
  currentRevision: Number(row.current_revision),
  destinationConversationId: text(row.destination_conversation_id),
  relatedHandoffId: text(row.related_handoff_id),
  sourceMessageId: text(row.source_message_id),
  attentionReason: text(row.attention_reason),
  createdAt: String(row.created_at),
  updatedAt: String(row.updated_at),
  closedAt: text(row.closed_at),
})

export const toRevision = (row: Row): HandoffRevision => {
  const details = json<
    Pick<
      HandoffRevision,
      'requirements' | 'constraints' | 'acceptanceCriteria' | 'verification'
    >
  >(row.details_json)
  return {
    handoffId: String(row.handoff_id),
    revision: Number(row.revision),
    scopeVersion: Number(row.scope_version),
    objective: String(row.objective),
    instructions: String(row.instructions),
    requirements: details.requirements,
    constraints: details.constraints,
    acceptanceCriteria: details.acceptanceCriteria,
    verification: details.verification,
    reason: text(row.reason),
    sourceMessageId: text(row.source_message_id),
    createdBy: actor(row.created_by_json),
    createdAt: String(row.created_at),
    committedAt: text(row.committed_at),
  }
}

export const toAssignment = (row: Row): HandoffAssignment => ({
  id: String(row.id),
  handoffId: String(row.handoff_id),
  conversationId: String(row.conversation_id),
  assignedAt: String(row.assigned_at),
  assignedBy: actor(row.assigned_by_json),
  endedAt: text(row.ended_at),
  endedReason: text(row.ended_reason),
})

export const toRun = (row: Row): HandoffRun => ({
  id: String(row.id),
  handoffId: String(row.handoff_id),
  revision: Number(row.revision),
  initiativeId: String(row.initiative_id),
  authorizationId: String(row.authorization_id),
  scopeVersion: Number(row.scope_version),
  destinationConversationId: String(row.destination_conversation_id),
  status: String(row.status) as HandoffRun['status'],
  activitySessionId: text(row.activity_session_id),
  providerSessionId: text(row.provider_session_id),
  providerTurnId: text(row.provider_turn_id),
  workspaceId: text(row.workspace_id),
  workspaceBranch: text(row.workspace_branch),
  baseCommitSha: text(row.base_commit_sha),
  headCommitSha: text(row.head_commit_sha),
  instructionMessageId: text(row.instruction_message_id),
  reportRequestMessageId: text(row.report_request_message_id),
  modelId: text(row.model_id),
  runtimeKind: text(row.runtime_kind),
  reportMessageId: text(row.report_message_id),
  failure: text(row.failure),
  reportRequestedAt: text(row.report_requested_at),
  permissionRequestedAt: text(row.permission_requested_at),
  createdAt: String(row.created_at),
  startedAt: text(row.started_at),
  completedAt: text(row.completed_at),
})

export const toDelivery = (row: Row): HandoffDelivery => ({
  id: String(row.id),
  initiativeId: String(row.initiative_id),
  handoffId: String(row.handoff_id),
  revision: row.revision === null ? null : Number(row.revision),
  runId: text(row.run_id),
  sourceConversationId: String(row.source_conversation_id),
  destinationConversationId: String(row.destination_conversation_id),
  purpose: String(row.purpose) as HandoffDelivery['purpose'],
  messageId: text(row.message_id),
  status: String(row.status) as HandoffDelivery['status'],
  idempotencyKey: String(row.idempotency_key),
  attemptCount: Number(row.attempt_count),
  failure: text(row.failure),
  submittedAt: text(row.submitted_at),
  createdAt: String(row.created_at),
  updatedAt: String(row.updated_at),
})

export const toEvent = (row: Row): HandoffEvent => ({
  id: String(row.id),
  sequence: Number(row.sequence),
  initiativeId: String(row.initiative_id),
  handoffId: text(row.handoff_id),
  runId: text(row.run_id),
  deliveryId: text(row.delivery_id),
  type: String(row.type),
  actor: actor(row.actor_json),
  scopeVersion: row.scope_version === null ? null : Number(row.scope_version),
  revision: row.revision === null ? null : Number(row.revision),
  authorizationId: text(row.authorization_id),
  details: json<Record<string, unknown>>(row.details_json),
  occurredAt: String(row.occurred_at),
})

/** The current destination joins the open assignment; history stays in its table. */
export const handoffSelect = `
  SELECT h.*, a.conversation_id AS destination_conversation_id
  FROM handoffs AS h
  LEFT JOIN handoff_assignments AS a ON a.handoff_id = h.id AND a.ended_at IS NULL`

export function readInitiativeRow(props: {
  store: HandoffStore
  initiativeId: string
}): Initiative {
  const row = props.store.database
    .prepare('SELECT * FROM initiatives WHERE id = ? AND project_id = ?')
    .get(props.initiativeId, props.store.projectId) as Row | undefined
  if (!row) throw notFound('This initiative does not exist in this project.')
  return toInitiative(row)
}

export function readHandoffRow(props: {
  store: HandoffStore
  handoffId: string
}): Handoff {
  const row = props.store.database
    .prepare(`${handoffSelect} WHERE h.id = ? AND h.project_id = ?`)
    .get(props.handoffId, props.store.projectId) as Row | undefined
  if (!row) throw notFound('This handoff does not exist in this project.')
  return toHandoff(row)
}

export function readScopeVersionRow(props: {
  store: HandoffStore
  initiativeId: string
  version: number
}): InitiativeScopeVersion {
  const row = props.store.database
    .prepare(
      'SELECT * FROM initiative_scope_versions WHERE initiative_id = ? AND version = ?',
    )
    .get(props.initiativeId, props.version) as Row | undefined
  if (!row) throw notFound('This scope version does not exist.')
  return toScopeVersion(row)
}

/** The authorization that currently lets the initiative coordinate work, if any. */
export function readActiveAuthorization(props: {
  store: HandoffStore
  initiativeId: string
}): InitiativeAuthorization | null {
  const row = props.store.database
    .prepare(
      "SELECT * FROM initiative_authorizations WHERE initiative_id = ? AND status = 'active'",
    )
    .get(props.initiativeId) as Row | undefined
  return row ? toAuthorization(row) : null
}

export type HandoffEventType =
  | 'initiative_created'
  | 'initiative_scope_changed'
  | 'initiative_authorization_requested'
  | 'initiative_authorized'
  | 'initiative_paused'
  | 'initiative_resumed'
  | 'initiative_authorization_revoked'
  | 'initiative_decision_required'
  | 'initiative_completed'
  | 'initiative_failed'
  | 'initiative_cancelled'
  | 'handoff_created'
  | 'revision_created'
  | 'destination_assigned'
  | 'destination_replaced'
  | 'dispatch_requested'
  | 'dispatch_released'
  | 'implementation_started'
  | 'implementation_report_submitted'
  | 'implementation_completed'
  | 'implementation_failed'
  | 'execution_interrupted'
  | 'review_requested'
  | 'changes_requested'
  | 'implementation_accepted'
  | 'handoff_cancelled'
  | 'delivery_recorded'
  | 'delivery_succeeded'
  | 'delivery_failed'
  | 'delivery_cancelled'
  | 'execution_limit_reached'
  | 'report_requested'
  | 'clarification_requested'
  | 'clarification_resolved'
  | 'clarification_answered'
  | 'clarification_escalated'
  | 'clarification_decided'
  | 'clarification_cancelled'
  | 'clarification_expired'
  | 'clarification_failed'
  | 'attention_required'
  | 'attention_cleared'
  | 'dispatch_waiting'
  | 'permission_requested'
  | 'permission_resolved'

/**
 * Appends one event. Callers run it inside the same transaction as the state
 * change it describes, so the two commit or roll back together.
 */
export function recordEvent(props: {
  store: HandoffStore
  initiativeId: string
  type: HandoffEventType
  actor: HandoffActor
  occurredAt: string
  handoffId?: string
  runId?: string
  deliveryId?: string
  scopeVersion?: number
  revision?: number
  authorizationId?: string
  details?: Record<string, unknown>
}): { eventId: string } {
  const eventId = newId()
  props.store.database
    .prepare(
      `INSERT INTO handoff_events (id, project_id, initiative_id, handoff_id, run_id, delivery_id, type, actor_json, scope_version, revision, authorization_id, details_json, occurred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      eventId,
      props.store.projectId,
      props.initiativeId,
      props.handoffId ?? null,
      props.runId ?? null,
      props.deliveryId ?? null,
      props.type,
      actorJson(props.actor),
      props.scopeVersion ?? null,
      props.revision ?? null,
      props.authorizationId ?? null,
      JSON.stringify(props.details ?? {}),
      props.occurredAt,
    )
  return { eventId }
}

/** Keyset pagination over (created_at, id), newest first. */
export const encodeCursor = (props: { createdAt: string; id: string }): string =>
  Buffer.from(JSON.stringify([props.createdAt, props.id])).toString('base64url')

export function decodeCursor(props: { cursor?: string }): {
  after: { createdAt: string; id: string } | null
} {
  if (!props.cursor) return { after: null }
  try {
    const [createdAt, id] = JSON.parse(
      Buffer.from(props.cursor, 'base64url').toString('utf8'),
    ) as unknown[]
    if (typeof createdAt === 'string' && typeof id === 'string')
      return { after: { createdAt, id } }
  } catch {
    // Reported below.
  }
  throw rejected('The page cursor is invalid.')
}
