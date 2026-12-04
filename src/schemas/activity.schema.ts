import { z } from 'zod'

const id = z.string().min(1).max(512)
const timestamp = z.iso.datetime({ offset: true })
export const activityEventTypeSchema = z.enum([
  'conversation_started',
  'conversation_resumed',
  'user_message',
  'agent_response',
  'turn_completed',
  'session_completed',
  'session_interrupted',
  'session_failed',
  'file_changes',
  'tool_activity',
  'approval_requested',
  'approval_resolved',
  'task_lifecycle_changed',
  'feature_lifecycle_changed',
])

export const activityIdentitySchema = z
  .object({
    featureId: id.optional(),
    taskId: id.optional(),
    agentId: id.optional(),
    conversationId: id.optional(),
    agentTypeId: id.optional(),
    provider: id.optional(),
    model: id.optional(),
    harness: id.optional(),
    client: id.optional(),
    nativeSessionId: id.optional(),
    runId: id.optional(),
    workspaceId: id.optional(),
    planVersion: id.optional(),
  })
  .strict()

export const developmentSessionSchema = activityIdentitySchema.extend({
  id,
  startedAt: timestamp,
})

export const activityEventSchema = activityIdentitySchema.extend({
  version: z.literal(1),
  source: id,
  sourceId: id,
  type: activityEventTypeSchema,
  occurredAt: timestamp,
  sessionId: id.optional(),
  reference: z
    .object({
      kind: z.enum([
        'conversation',
        'conversation_message',
        'feature_agent',
        'feature_message',
        'agent_run',
        'task_history',
        'feature_history',
        'feature_definition',
        'feature_approval',
        'provider_item',
        'provider_turn',
        'provider_request',
        'workspace_file',
        'workspace_file_fingerprint',
      ]),
      id,
    })
    .strict()
    .optional(),
  metadata: z
    .object({
      status: id.optional(),
      previousStatus: id.optional(),
      kind: id.optional(),
      count: z.number().int().nonnegative().optional(),
    })
    .strict()
    .optional(),
})

export type ActivityEventInput = z.input<typeof activityEventSchema>
export type ActivityEventType = z.infer<typeof activityEventTypeSchema>
export type ActivityIdentity = z.infer<typeof activityIdentitySchema>
export type DevelopmentSession = z.infer<typeof developmentSessionSchema>
export type ActivityEvent = ActivityEventInput & {
  id: string
  projectId: string
  origin: 'live' | 'historical'
}

export const preservedActivityMessageSchema = z
  .object({
    featureId: id.optional(),
    conversationId: id,
    source: id,
    sourceId: id,
    messageId: id,
    occurredAt: timestamp,
    // Position inside a same-timestamp source batch, when the source provides ordering.
    ordinal: z.number().int().nonnegative().optional(),
    role: z.enum(['user', 'agent']),
    text: z.string().min(1).max(40_000),
    sessionId: id.optional(),
  })
  .strict()

export const activityCoverageSchema = z
  .object({
    featureId: id.optional(),
    conversationId: id,
    sourceKey: z.string().min(1).max(4096).optional(),
    sourceStatus: z.enum(['unknown', 'available', 'truncated', 'missing']),
    reason: z
      .enum([
        'source-limit',
        'source-missing',
        'source-unreadable',
        'source-incomplete',
        'legacy-window',
        'runtime-only',
      ])
      .optional(),
    observedStart: z.boolean().optional(),
    /** The title the user gave the conversation, when its source records one. */
    title: z.string().trim().min(1).max(120).optional(),
  })
  .strict()

export type PreservedActivityMessage = z.infer<typeof preservedActivityMessageSchema>
export type ActivityCoverage = z.infer<typeof activityCoverageSchema>
