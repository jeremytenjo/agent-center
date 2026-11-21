import { z } from 'zod'

import { decisionIdSchema, requirementIdSchema, taskIdSchema } from './ids'

export const decisionAlternativeSchema = z
  .object({
    option: z.string(),
    rationale: z.string(),
    tradeoffs: z.string().optional(),
  })
  .strict()

export const decisionSchema = z
  .object({
    id: decisionIdSchema,
    title: z.string(),
    context: z.string(),
    decision: z.string(),
    alternatives: z.array(decisionAlternativeSchema).default([]),
    rationale: z.string(),
    tradeoffs: z.array(z.string()).default([]),
    status: z.enum(['proposed', 'approved', 'superseded']).default('proposed'),
    affectedRequirementIds: z.array(requirementIdSchema).default([]),
    affectedTaskIds: z.array(taskIdSchema).default([]),
    supersededBy: decisionIdSchema.optional(),
    proposedBy: z.string().optional(),
    approval: z
      .object({
        approvedBy: z.string(),
        approvedAt: z.string(),
        note: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export type DecisionAlternative = z.infer<typeof decisionAlternativeSchema>
export type Decision = z.infer<typeof decisionSchema>
export type DecisionInput = z.input<typeof decisionSchema>
