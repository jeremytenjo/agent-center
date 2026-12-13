import { z } from 'zod'

import { agentConversationIdSchema } from './agentType.schema'

/**
 * Agent handoffs: a Manager conversation coordinates implementation
 * conversations inside a human-authorized initiative. These are the validated
 * contracts; the records live in the local SQLite database (see
 * docs/agent-handoffs.md) and conversations stay authoritative in their files.
 */

export const handoffRecordIdSchema = z.string().uuid()

const textSchema = (props: { max: number }) => z.string().trim().min(1).max(props.max)
const itemsSchema = z.array(textSchema({ max: 2_000 })).max(100)
const messageIdSchema = z.string().trim().min(1).max(80)

export const initiativeStatusSchema = z.enum([
  'draft',
  'awaiting_authorization',
  'authorized',
  'active',
  'awaiting_decision',
  'paused',
  'completed',
  'failed',
  'cancelled',
])

/** Ended authorizations are superseded by a newer scope, revoked, or closed with the initiative. */
export const initiativeAuthorizationStatusSchema = z.enum([
  'active',
  'superseded',
  'revoked',
  'closed',
])

export const handoffStatusSchema = z.enum([
  'draft',
  'ready',
  'queued',
  'implementing',
  'clarification_required',
  'awaiting_review',
  'changes_requested',
  'accepted',
  'failed',
  'cancelled',
])

export const handoffRunStatusSchema = z.enum([
  'reserved',
  'running',
  'completed',
  'failed',
  'interrupted',
  'cancelled',
])

export const handoffDeliveryPurposeSchema = z.enum([
  'implementation_instructions',
  'implementation_report',
  'clarification_request',
  'clarification_response',
  'revision_instructions',
  'review_feedback',
  'failure_notification',
])

export const handoffDeliveryStatusSchema = z.enum([
  'pending',
  'delivered',
  'failed',
  'cancelled',
])

/**
 * Bounds on autonomous execution, approved with a scope version. Only a human
 * authorization of a new scope version can raise them. `maxDurationMinutes`
 * bounds one implementation run: the runtime stops a run that has been
 * running longer and records it as interrupted.
 */
export const executionLimitsSchema = z
  .object({
    maxConcurrentRuns: z.number().int().min(1).max(10),
    maxAttemptsPerHandoff: z.number().int().min(1).max(20),
    maxRevisionCycles: z.number().int().min(0).max(20),
    maxTotalAttempts: z.number().int().min(1).max(200),
    maxDurationMinutes: z.number().int().min(1).max(10_080).optional(),
  })
  .strict()
  .refine((limits) => limits.maxTotalAttempts >= limits.maxAttemptsPerHandoff, {
    message: 'The total attempt limit must allow at least one handoff’s attempts.',
  })

/** Conservative defaults: one implementation at a time, a few retries. */
export const defaultExecutionLimits: ExecutionLimits = {
  maxConcurrentRuns: 1,
  maxAttemptsPerHandoff: 3,
  maxRevisionCycles: 3,
  maxTotalAttempts: 20,
}

/** What a scope version approves. Immutable once written. */
export const initiativeScopeSchema = z
  .object({
    scope: textSchema({ max: 20_000 }),
    requirements: itemsSchema.default([]),
    constraints: itemsSchema.default([]),
    acceptanceCriteria: itemsSchema.default([]),
    exclusions: itemsSchema.default([]),
    limits: executionLimitsSchema.optional(),
  })
  .strict()

export const createInitiativeInputSchema = z
  .object({
    managerConversationId: agentConversationIdSchema,
    title: textSchema({ max: 200 }),
    objective: textSchema({ max: 8_000 }),
    sourceMessageId: messageIdSchema.optional(),
    scope: initiativeScopeSchema,
  })
  .strict()

export const reviseInitiativeScopeInputSchema = z
  .object({
    expectedScopeVersion: z.number().int().min(1),
    reason: textSchema({ max: 2_000 }),
    sourceMessageId: messageIdSchema.optional(),
    scope: initiativeScopeSchema,
  })
  .strict()

/** A human authorizes one exact scope version; see the trust notes in the docs. */
export const authorizeInitiativeInputSchema = z
  .object({
    confirmHuman: z.literal(true),
    authorizedBy: textSchema({ max: 200 }),
    expectedScopeVersion: z.number().int().min(1),
    note: z.string().trim().max(2_000).optional(),
  })
  .strict()

export const initiativeHumanActionInputSchema = z
  .object({
    confirmHuman: z.literal(true),
    actedBy: textSchema({ max: 200 }),
    reason: z.string().trim().max(2_000).optional(),
  })
  .strict()

export const handoffRevisionInputSchema = z
  .object({
    objective: textSchema({ max: 8_000 }),
    instructions: textSchema({ max: 40_000 }),
    requirements: itemsSchema.default([]),
    constraints: itemsSchema.default([]),
    acceptanceCriteria: itemsSchema.default([]),
    verification: itemsSchema.default([]),
    reason: z.string().trim().max(2_000).optional(),
    sourceMessageId: messageIdSchema.optional(),
  })
  .strict()

export const createHandoffInputSchema = z
  .object({
    initiativeId: handoffRecordIdSchema,
    title: textSchema({ max: 200 }),
    objective: textSchema({ max: 8_000 }),
    relatedHandoffId: handoffRecordIdSchema.optional(),
    sourceMessageId: messageIdSchema.optional(),
    revision: handoffRevisionInputSchema.optional(),
  })
  .strict()

export const createHandoffRevisionInputSchema = handoffRevisionInputSchema
  .extend({ expectedRevision: z.number().int().min(0) })
  .strict()

export const assignHandoffDestinationInputSchema = z
  .object({
    conversationId: agentConversationIdSchema,
    /** The current destination the caller saw, or null when there was none. */
    expectedConversationId: agentConversationIdSchema.nullable(),
    reason: z.string().trim().max(2_000).optional(),
  })
  .strict()

/** Who acted. A human name is a label the caller supplied, not authentication. */
export const handoffActorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('human'), name: z.string(), trusted: z.boolean() }).strict(),
  z.object({ kind: z.literal('conversation'), conversationId: z.string() }).strict(),
  z.object({ kind: z.literal('system'), reason: z.string() }).strict(),
])

export const initiativeListQuerySchema = z
  .object({
    managerConversationId: agentConversationIdSchema.optional(),
    status: initiativeStatusSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().max(200).optional(),
  })
  .strict()

export const handoffListQuerySchema = z
  .object({
    initiativeId: handoffRecordIdSchema.optional(),
    managerConversationId: agentConversationIdSchema.optional(),
    destinationConversationId: agentConversationIdSchema.optional(),
    status: handoffStatusSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().max(200).optional(),
  })
  .strict()

/**
 * The outcome an implementation agent reports. `interrupted` is never
 * reported by an agent: Agent Center records it from the runtime.
 */
export const handoffReportOutcomeSchema = z.enum([
  'completed',
  'partial',
  'blocked',
  'failed',
])

const shortItemsSchema = z.array(textSchema({ max: 1_000 })).max(50)

/**
 * A structured implementation report. Everything in it is the implementation
 * agent's own account; Agent Center keeps it apart from the runtime evidence
 * it records itself (turn outcome, files the runtime saw change).
 */
export const handoffReportInputSchema = z
  .object({
    outcome: handoffReportOutcomeSchema,
    summary: textSchema({ max: 8_000 }),
    requirementsAddressed: shortItemsSchema.default([]),
    acceptanceCriteria: z
      .array(
        z
          .object({
            criterion: textSchema({ max: 1_000 }),
            status: z.enum(['met', 'not_met', 'unverified']),
            evidence: z.string().trim().max(2_000).optional(),
          })
          .strict(),
      )
      .max(50)
      .default([]),
    changes: shortItemsSchema.default([]),
    filesChanged: z
      .array(textSchema({ max: 500 }))
      .max(200)
      .default([]),
    tests: z
      .array(
        z
          .object({
            command: textSchema({ max: 500 }),
            result: z.enum(['passed', 'failed', 'not_run']),
            details: z.string().trim().max(2_000).optional(),
          })
          .strict(),
      )
      .max(50)
      .default([]),
    decisions: shortItemsSchema.default([]),
    deviations: shortItemsSchema.default([]),
    limitations: shortItemsSchema.default([]),
    blockers: shortItemsSchema.default([]),
    artifacts: shortItemsSchema.default([]),
    nextActions: shortItemsSchema.default([]),
  })
  .strict()

/**
 * Marks a conversation message that Agent Center delivered or recorded for a
 * handoff, so the thread can show where it came from. A user-role message with
 * this marker was written by the Manager or by Agent Center, never typed by
 * the human. Conversations reference handoff records by id only.
 */
export const conversationHandoffMarkerSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.enum(['instructions', 'report_request']),
      deliveryId: z.string().max(80).optional(),
      runId: z.string().max(80),
      handoffId: z.string().max(80),
      initiativeId: z.string().max(80),
      revision: z.number().int().min(1),
      handoffTitle: z.string().max(200),
      managerConversationId: z.string().max(80),
    })
    .passthrough(),
  z
    .object({
      kind: z.enum(['report', 'failure']),
      deliveryId: z.string().max(80),
      runId: z.string().max(80),
      handoffId: z.string().max(80),
      initiativeId: z.string().max(80),
      revision: z.number().int().min(1),
      handoffTitle: z.string().max(200),
      implementationConversationId: z.string().max(80),
      outcome: z.string().max(40),
    })
    .passthrough(),
  z
    .object({
      /**
       * In the Manager conversation: an implementation question (stage
       * `question`) or the user's decision on an escalated one (`decision`).
       */
      kind: z.literal('clarification_request'),
      stage: z.enum(['question', 'decision']),
      deliveryId: z.string().max(80),
      clarificationId: z.string().max(80),
      runId: z.string().max(80),
      handoffId: z.string().max(80),
      initiativeId: z.string().max(80),
      revision: z.number().int().min(1),
      handoffTitle: z.string().max(200),
      implementationConversationId: z.string().max(80),
    })
    .passthrough(),
  z
    .object({
      /** In the implementation conversation: the Manager's answer, never the user's. */
      kind: z.literal('clarification_response'),
      deliveryId: z.string().max(80),
      clarificationId: z.string().max(80),
      runId: z.string().max(80),
      handoffId: z.string().max(80),
      initiativeId: z.string().max(80),
      revision: z.number().int().min(1),
      handoffTitle: z.string().max(200),
      managerConversationId: z.string().max(80),
      /** Whether a decision the user made on escalation informed the answer. */
      decided: z.boolean().optional(),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal('notices'),
      /** The last handoff event this notice covers; later notices continue after it. */
      lastSequence: z.number().int().min(0),
      items: z
        .array(
          z
            .object({
              type: z.string().max(80),
              text: z.string().max(1_000),
              initiativeId: z.string().max(80),
              handoffId: z.string().max(80).optional(),
              conversationId: z.string().max(80).optional(),
            })
            .passthrough(),
        )
        .max(50),
    })
    .passthrough(),
])

export type ConversationHandoffMarker = z.infer<typeof conversationHandoffMarkerSchema>
export type HandoffReportInput = z.input<typeof handoffReportInputSchema>
export type HandoffReportContent = z.infer<typeof handoffReportInputSchema>
export type HandoffReportOutcome = z.infer<typeof handoffReportOutcomeSchema>

export type HandoffReport = HandoffReportContent & {
  id: string
  initiativeId: string
  handoffId: string
  revision: number
  runId: string
  conversationId: string
  submittedAt: string
}

/** Who is calling an agent-facing handoff tool, as proven by its runtime credential. */
export type HandoffCaller = {
  conversationId: string
  role: 'manager' | 'implementation'
}

export type InitiativeStatus = z.infer<typeof initiativeStatusSchema>
export type InitiativeAuthorizationStatus = z.infer<
  typeof initiativeAuthorizationStatusSchema
>
export type HandoffStatus = z.infer<typeof handoffStatusSchema>
export type HandoffRunStatus = z.infer<typeof handoffRunStatusSchema>
export type HandoffDeliveryPurpose = z.infer<typeof handoffDeliveryPurposeSchema>
export type HandoffDeliveryStatus = z.infer<typeof handoffDeliveryStatusSchema>
export type ExecutionLimits = z.infer<typeof executionLimitsSchema>
export type InitiativeScope = z.infer<typeof initiativeScopeSchema>
export type InitiativeScopeInput = z.input<typeof initiativeScopeSchema>
export type CreateInitiativeInput = z.input<typeof createInitiativeInputSchema>
export type ReviseInitiativeScopeInput = z.input<typeof reviseInitiativeScopeInputSchema>
export type AuthorizeInitiativeInput = z.infer<typeof authorizeInitiativeInputSchema>
export type HandoffRevisionInput = z.input<typeof handoffRevisionInputSchema>
export type CreateHandoffInput = z.input<typeof createHandoffInputSchema>
export type CreateHandoffRevisionInput = z.input<typeof createHandoffRevisionInputSchema>
export type AssignHandoffDestinationInput = z.infer<
  typeof assignHandoffDestinationInputSchema
>
export type HandoffActor = z.infer<typeof handoffActorSchema>

export type Initiative = {
  id: string
  projectId: string
  managerConversationId: string
  title: string
  objective: string
  status: InitiativeStatus
  currentScopeVersion: number
  authorizationId: string | null
  sourceMessageId: string | null
  createdAt: string
  updatedAt: string
  closedAt: string | null
  closedReason: string | null
}

export type InitiativeScopeVersion = {
  initiativeId: string
  version: number
  scope: string
  requirements: string[]
  constraints: string[]
  acceptanceCriteria: string[]
  exclusions: string[]
  limits: ExecutionLimits
  reason: string | null
  sourceMessageId: string | null
  createdBy: HandoffActor
  createdAt: string
}

export type InitiativeAuthorization = {
  id: string
  initiativeId: string
  scopeVersion: number
  status: InitiativeAuthorizationStatus
  limits: ExecutionLimits
  authorizedBy: HandoffActor
  authorizedAt: string
  note: string | null
  endedAt: string | null
  endedBy: HandoffActor | null
  endedReason: string | null
}

export type Handoff = {
  id: string
  initiativeId: string
  projectId: string
  managerConversationId: string
  title: string
  objective: string
  status: HandoffStatus
  currentRevision: number
  destinationConversationId: string | null
  relatedHandoffId: string | null
  sourceMessageId: string | null
  /** Why Agent Center stopped dispatching this handoff on its own, until the Manager acts. */
  attentionReason: string | null
  createdAt: string
  updatedAt: string
  closedAt: string | null
}

export type HandoffRevision = {
  handoffId: string
  revision: number
  scopeVersion: number
  objective: string
  instructions: string
  requirements: string[]
  constraints: string[]
  acceptanceCriteria: string[]
  verification: string[]
  reason: string | null
  sourceMessageId: string | null
  createdBy: HandoffActor
  createdAt: string
  /** Set when a run first reserves it; the revision is immutable from then on. */
  committedAt: string | null
}

export type HandoffAssignment = {
  id: string
  handoffId: string
  conversationId: string
  assignedAt: string
  assignedBy: HandoffActor
  endedAt: string | null
  endedReason: string | null
}

export type HandoffRun = {
  id: string
  handoffId: string
  revision: number
  initiativeId: string
  authorizationId: string
  scopeVersion: number
  destinationConversationId: string
  status: HandoffRunStatus
  activitySessionId: string | null
  providerSessionId: string | null
  providerTurnId: string | null
  workspaceId: string | null
  workspaceBranch: string | null
  baseCommitSha: string | null
  headCommitSha: string | null
  instructionMessageId: string | null
  reportRequestMessageId: string | null
  modelId: string | null
  runtimeKind: string | null
  reportMessageId: string | null
  failure: string | null
  /** When Agent Center asked the agent once more for a missing report. */
  reportRequestedAt: string | null
  /** Since when the runtime has waited for the user on a provider permission; null when it does not. */
  permissionRequestedAt: string | null
  createdAt: string
  startedAt: string | null
  completedAt: string | null
}

export type HandoffEvent = {
  id: string
  sequence: number
  initiativeId: string
  handoffId: string | null
  runId: string | null
  deliveryId: string | null
  type: string
  actor: HandoffActor
  scopeVersion: number | null
  revision: number | null
  authorizationId: string | null
  details: Record<string, unknown>
  occurredAt: string
}

export type HandoffDelivery = {
  id: string
  initiativeId: string
  handoffId: string
  revision: number | null
  runId: string | null
  sourceConversationId: string
  destinationConversationId: string
  purpose: HandoffDeliveryPurpose
  messageId: string | null
  status: HandoffDeliveryStatus
  idempotencyKey: string
  attemptCount: number
  failure: string | null
  /** Set just before a send starts; a pending delivery with it set may already be in the thread. */
  submittedAt: string | null
  createdAt: string
  updatedAt: string
}
