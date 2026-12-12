import { z } from 'zod'

import { handoffRecordIdSchema } from './handoff.schema'

/**
 * Manager-mediated clarification. An implementation agent's routine question
 * goes to the Manager that originated its handoff, which answers it or
 * escalates it to the user as a decision. Privileged provider permissions are
 * never clarifications: they stay with the user in the implementation
 * conversation.
 */

const text = (max: number) => z.string().trim().min(1).max(max)

/**
 * - awaiting_manager: the question (or the user's decision on it) waits for the Manager;
 * - awaiting_user: the Manager escalated it; the user decides;
 * - answered: the Manager's answer is recorded and waits to be delivered;
 * - resolved: the answer reached the implementation runtime;
 * - cancelled: the run, handoff, or initiative ended or lost authorization first;
 * - expired: the runtime question stopped waiting before the answer arrived;
 * - failed: the answer could not be delivered.
 */
export const clarificationStatusSchema = z.enum([
  'awaiting_manager',
  'awaiting_user',
  'answered',
  'resolved',
  'cancelled',
  'expired',
  'failed',
])

export const openClarificationStatuses = [
  'awaiting_manager',
  'awaiting_user',
  'answered',
] as const satisfies readonly ClarificationStatus[]

/** States the Manager and Agent Center handle without the user. */
export const autonomousClarificationStatuses = [
  'awaiting_manager',
  'answered',
] as const satisfies readonly ClarificationStatus[]

/**
 * - agent_tool: the agent called handoff_request_clarification and ended its turn;
 * - runtime_question: the provider's own question tool is waiting inside a live turn.
 */
export const clarificationSourceSchema = z.enum(['agent_tool', 'runtime_question'])

export const clarificationOptionSchema = z
  .object({
    label: text(200),
    description: z.string().trim().max(1_000).optional(),
  })
  .strict()

export const clarificationRequestInputSchema = z
  .object({
    question: text(4_000),
    options: z.array(clarificationOptionSchema).max(8).default([]),
    context: z.string().trim().max(4_000).optional(),
  })
  .strict()

export const clarificationResponseInputSchema = z
  .object({
    answer: text(8_000),
    /** The option chosen, when the question offered options. */
    choice: z.string().trim().max(200).optional(),
  })
  .strict()

export const clarificationEscalationInputSchema = z
  .object({
    reason: text(2_000),
    recommendation: z.string().trim().max(2_000).optional(),
    alternatives: z.array(text(500)).max(6).default([]),
    tradeoffs: z.string().trim().max(2_000).optional(),
    /** Whether any choice would need a new scope version and authorization. */
    scopeExpansion: z.boolean().default(false),
  })
  .strict()

export const clarificationDecisionInputSchema = z
  .object({
    /** The alternative chosen, when the escalation offered alternatives. */
    choice: z.string().trim().max(500).optional(),
    note: z.string().trim().max(4_000).optional(),
    decidedBy: text(200),
    confirmHuman: z.literal(true),
  })
  .strict()
  .refine((input) => Boolean(input.choice || input.note), {
    message: 'Choose an alternative or write your decision.',
  })

export type ClarificationStatus = z.infer<typeof clarificationStatusSchema>
export type ClarificationSource = z.infer<typeof clarificationSourceSchema>
export type ClarificationOption = z.infer<typeof clarificationOptionSchema>
export type ClarificationRequestInput = z.input<typeof clarificationRequestInputSchema>
export type ClarificationEscalation = z.infer<typeof clarificationEscalationInputSchema>

export type ClarificationResponder =
  | { kind: 'manager'; conversationId: string }
  | { kind: 'human'; name: string; trusted: boolean }

export type HandoffClarification = {
  id: string
  initiativeId: string
  handoffId: string
  runId: string
  revision: number
  scopeVersion: number
  implementationConversationId: string
  managerConversationId: string
  source: ClarificationSource
  /** The provider question this answers, for runtime questions. */
  runtimeQuestionId: string | null
  question: string
  options: ClarificationOption[]
  context: string | null
  status: ClarificationStatus
  escalation: (ClarificationEscalation & { escalatedAt: string }) | null
  decision: {
    choice: string | null
    note: string | null
    decidedBy: { name: string; trusted: boolean }
    decidedAt: string
  } | null
  response: {
    answer: string
    choice: string | null
    respondedBy: ClarificationResponder
    respondedAt: string
    /** The authorized scope version the answer was given under. */
    scopeVersion: number
  } | null
  /** Why it was cancelled, expired, or failed. */
  outcomeNote: string | null
  createdAt: string
  updatedAt: string
  resolvedAt: string | null
}

export const clarificationListQuerySchema = z
  .object({
    managerConversationId: z.string().uuid().optional(),
    handoffId: handoffRecordIdSchema.optional(),
    status: clarificationStatusSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()
