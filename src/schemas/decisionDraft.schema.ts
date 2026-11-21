import { z } from 'zod'

import { decisionSchema } from './decision.schema'
import {
  decisionIdSchema,
  openQuestionIdSchema,
  requirementIdSchema,
  taskIdSchema,
} from './ids'

/**
 * Who wrote a proposal. Approval stays human-only; authorship is recorded so the
 * reviewer can see which agent, session, and model produced a draft.
 */
export const authorSchema = z
  .object({
    type: z.enum(['agent', 'human']),
    id: z.string().trim().min(1).max(200),
    agentId: z.string().trim().max(200).optional(),
    sessionId: z.string().trim().max(200).optional(),
    model: z.string().trim().max(120).optional(),
  })
  .strict()

export const decisionDraftSchema = z
  .object({
    id: decisionIdSchema,
    content: decisionSchema,
    author: authorSchema,
    basedOnPlanVersion: z.string().min(1).max(120),
    supersedes: decisionIdSchema.optional(),
    status: z.enum(['draft', 'rejected']).default('draft'),
    sources: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
    createdAt: z.string(),
    reviewedBy: z.string().trim().max(200).optional(),
    reviewedAt: z.string().optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .strict()

export const decisionDraftInputSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    context: z.string().trim().min(1).max(5000),
    decision: z.string().trim().min(1).max(5000),
    alternatives: z
      .array(
        z
          .object({
            option: z.string().trim().min(1).max(300),
            rationale: z.string().trim().min(1).max(2000),
            tradeoffs: z.string().trim().max(2000).optional(),
          })
          .strict(),
      )
      .max(10)
      .default([]),
    rationale: z.string().trim().min(1).max(5000),
    tradeoffs: z.array(z.string().trim().min(1).max(1000)).max(20).default([]),
    affectedRequirementIds: z.array(requirementIdSchema).max(50).default([]),
    affectedTaskIds: z.array(taskIdSchema).max(50).default([]),
    supersedes: decisionIdSchema.optional(),
    sources: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  })
  .strict()

export const questionProposalSchema = z
  .object({
    questionId: openQuestionIdSchema,
    answer: z.string().trim().min(1).max(5000),
    evidence: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
    author: authorSchema,
    basedOnPlanVersion: z.string().min(1).max(120),
    createdAt: z.string(),
  })
  .strict()

export type Author = z.infer<typeof authorSchema>
export type DecisionDraft = z.infer<typeof decisionDraftSchema>
export type DecisionDraftInput = z.infer<typeof decisionDraftInputSchema>
export type QuestionProposal = z.infer<typeof questionProposalSchema>
