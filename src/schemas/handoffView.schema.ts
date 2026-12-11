import { z } from 'zod'

import { agentConversationIdSchema } from './agentType.schema'
import type {
  Handoff,
  HandoffAssignment,
  HandoffDelivery,
  HandoffReport,
  HandoffRevision,
  HandoffRun,
  Initiative,
} from './handoff.schema'

/**
 * Read models for the Handoffs panel, the inline conversation cards, and the
 * attention counter. They are derived on every request from the authoritative
 * handoff records; nothing here is stored or independently mutable.
 */

/**
 * Status filters. Membership is defined once, in the handoffs module's
 * attention classification, and the server applies it, so every surface
 * agrees:
 * - active: implementing, clarification required, awaiting review, changes requested;
 * - queued: ready or queued, waiting to execute;
 * - attention: the actionable attention classification;
 * - completed: accepted, failed, or cancelled (success and failure stay distinct).
 */
export const handoffFilterSchema = z.enum([
  'all',
  'active',
  'queued',
  'attention',
  'completed',
])

export const handoffOverviewQuerySchema = z
  .object({
    /** Current-agent scope: the Manager's initiatives, or the work assigned to this conversation. */
    conversationId: agentConversationIdSchema.optional(),
    filter: handoffFilterSchema.default('all'),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().max(300).optional(),
  })
  .strict()

export const handoffAttentionKindSchema = z.enum([
  'authorization',
  'decision',
  'clarification',
  'failure',
  'intervention',
])

/** Why the person may need to act. Derived from persisted state, never stored. */
export const handoffAttentionSchema = z.object({
  kind: handoffAttentionKindSchema,
  reason: z.string(),
})

/** Why queued work has not started; waiting is not attention. */
export const handoffWaitingSchema = z.object({
  reason: z.string(),
  since: z.string().nullable(),
})

/** A conversation a handoff record refers to, as the panel can name and open it. */
export const handoffConversationRefSchema = z.object({
  id: z.string(),
  title: z.string(),
  typeName: z.string().nullable(),
  /** The model the conversation runs, from its snapshot. */
  modelId: z.string().nullable(),
  /** Started from the built-in Manager type. */
  manager: z.boolean(),
  archived: z.boolean(),
  /** False when the conversation was deleted; historical records keep the id. */
  exists: z.boolean(),
})

const recordSchema = <T>() =>
  z
    .object({ id: z.string() })
    .passthrough()
    .transform((value) => value as unknown as T)

const runSummarySchema = z
  .object({ id: z.string(), status: z.string() })
  .passthrough()
  .transform((value) => value as unknown as HandoffRunSummary)

export const handoffOverviewItemSchema = z.object({
  handoff: recordSchema<Handoff>(),
  attention: handoffAttentionSchema.nullable(),
  waiting: handoffWaitingSchema.nullable(),
  latestRun: runSummarySchema.nullable(),
})

export const initiativeOverviewItemSchema = z.object({
  initiative: recordSchema<Initiative>(),
  attention: handoffAttentionSchema.nullable(),
  /** Accepted handoffs out of the handoffs currently defined (cancelled ones excluded). */
  progress: z.object({ accepted: z.number(), total: z.number() }),
  handoffs: z.array(handoffOverviewItemSchema),
})

export const handoffSummarySchema = z.object({
  active: z.number(),
  queued: z.number(),
  attention: z.number(),
  completed: z.number(),
})

export const handoffOverviewSchema = z.object({
  scope: z.object({
    conversationId: z.string().nullable(),
    relation: z.enum(['manager', 'implementation', 'none']).nullable(),
  }),
  /** Counted by the server over every record in scope, not over this page. */
  summary: handoffSummarySchema,
  initiatives: z.array(initiativeOverviewItemSchema),
  nextCursor: z.string().nullable(),
  conversations: z.record(z.string(), handoffConversationRefSchema),
})

export const handoffViewSchema = z.object({
  handoff: recordSchema<Handoff>(),
  initiative: z
    .object({ id: z.string() })
    .passthrough()
    .transform((value) => value as unknown as HandoffViewInitiative),
  revisions: z.array(z.unknown()).transform((value) => value as HandoffRevision[]),
  assignments: z.array(z.unknown()).transform((value) => value as HandoffAssignment[]),
  runs: z.array(z.unknown()).transform((value) => value as HandoffRun[]),
  deliveries: z.array(z.unknown()).transform((value) => value as HandoffDelivery[]),
  reports: z.array(z.unknown()).transform((value) => value as HandoffReport[]),
  attention: handoffAttentionSchema.nullable(),
  waiting: handoffWaitingSchema.nullable(),
  conversations: z.record(z.string(), handoffConversationRefSchema),
  /** Present when requested: what Agent Center itself saw in each finished run's turns. */
  evidence: z
    .record(
      z.string(),
      z.object({
        turnOutcome: z.string(),
        runtimeError: z.string().nullable(),
        changedFiles: z.array(z.string()),
      }),
    )
    .optional(),
})

export type HandoffFilter = z.infer<typeof handoffFilterSchema>
export type HandoffOverviewQuery = z.input<typeof handoffOverviewQuerySchema>
export type HandoffAttention = z.infer<typeof handoffAttentionSchema>
export type HandoffAttentionKind = z.infer<typeof handoffAttentionKindSchema>
export type HandoffWaiting = z.infer<typeof handoffWaitingSchema>
export type HandoffConversationRef = z.infer<typeof handoffConversationRefSchema>
export type HandoffSummary = z.infer<typeof handoffSummarySchema>
export type HandoffRunSummary = Pick<
  HandoffRun,
  | 'id'
  | 'status'
  | 'revision'
  | 'destinationConversationId'
  | 'createdAt'
  | 'startedAt'
  | 'completedAt'
  | 'failure'
>
export type HandoffOverviewItem = z.infer<typeof handoffOverviewItemSchema>
export type InitiativeOverviewItem = z.infer<typeof initiativeOverviewItemSchema>
export type HandoffOverview = z.infer<typeof handoffOverviewSchema>
export type HandoffViewInitiative = Pick<
  Initiative,
  'id' | 'title' | 'status' | 'managerConversationId' | 'currentScopeVersion'
>
export type HandoffView = z.infer<typeof handoffViewSchema>
export type HandoffRunEvidence = NonNullable<HandoffView['evidence']>[string]
