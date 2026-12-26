import { z } from 'zod'

import { autonomyKindSchema } from './autonomy.schema'

export const pendingActionChoiceSchema = z.enum(['approve', 'reject', 'delegate'])

export type PendingActionChoice = z.infer<typeof pendingActionChoiceSchema>

/**
 * One thing a feature is waiting on, offered in its agent chat as buttons:
 * approve it, reject it, or let the agent decide it.
 */
export const pendingActionSchema = z
  .object({
    /** `plan`, `rubric:RUB-01`, `decision:D-03`, `question:Q-02`, `reopen:T-02`, `scope:T-03`, `unblock:T-04` or `merge`. */
    id: z.string().min(1).max(80),
    /** The autonomy kind it belongs to; `unblock` has none (agents may always unblock). */
    kind: z.union([autonomyKindSchema, z.literal('unblock')]),
    target: z.string().min(1).max(80),
    title: z.string().min(1).max(200),
    description: z.string().max(2000),
    approveLabel: z.string().min(1).max(60),
    rejectLabel: z.string().min(1).max(60).optional(),
    /** The person may hand this item to the agent. */
    canDelegate: z.boolean(),
    /** The person already handed it over; the agent has not acted yet. */
    delegated: z.boolean(),
    /** The project lets agents decide this kind, so the agent may act on its own. */
    agentDecides: z.boolean(),
  })
  .strict()

export type PendingAction = z.infer<typeof pendingActionSchema>

export const pendingActionsResponseSchema = z
  .object({ featureId: z.string(), actions: z.array(pendingActionSchema) })
  .strict()

export const pendingActionBodySchema = z
  .object({
    choice: pendingActionChoiceSchema,
    confirmHuman: z.literal(true),
    by: z.string().trim().min(1).max(200),
    /** The feature agent chat the person answered from; it is told the outcome. */
    agentId: z.string().trim().min(1).max(64).optional(),
  })
  .strict()

export const pendingActionResultSchema = z
  .object({
    featureId: z.string(),
    actionId: z.string(),
    choice: pendingActionChoiceSchema,
    summary: z.string(),
    agentNotified: z.boolean(),
  })
  .strict()

export type PendingActionResult = z.infer<typeof pendingActionResultSchema>
