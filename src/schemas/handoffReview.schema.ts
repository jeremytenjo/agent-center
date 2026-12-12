import { z } from 'zod'

import { handoffRecordIdSchema } from './handoff.schema'

/**
 * A Manager's structured review of one implementation attempt. It sits beside
 * the agent's own report and Agent Center's runtime evidence, and is distinct
 * from both: the report is what the agent claims, the evidence is what Agent
 * Center observed, and the review is the Manager's evaluation. Reviews are
 * kept as history; a later revision adds a new review, never edits one.
 */

const item = (max: number) => z.string().trim().min(1).max(max)

/** Where the Manager's judgement of a criterion came from. */
export const reviewEvidenceSourceSchema = z.enum([
  'agent_reported',
  'runtime_observed',
  'repository_derived',
  'manager_inspected',
  'none',
])

export const reviewCriterionAssessmentSchema = z
  .object({
    criterion: item(500),
    status: z.enum(['met', 'not_met', 'unverified']),
    evidence: z.string().trim().max(1_000).optional(),
    source: reviewEvidenceSourceSchema.optional(),
  })
  .strict()

export const handoffReviewInputSchema = z
  .object({
    decision: z.enum(['accepted', 'changes_requested']),
    feedback: z.string().trim().max(4_000).optional(),
    /** The attempt reviewed; defaults to the latest finished attempt of the current revision. */
    runId: handoffRecordIdSchema.optional(),
    criteria: z.array(reviewCriterionAssessmentSchema).max(30).default([]),
    deficiencies: z.array(item(1_000)).max(20).default([]),
    verificationGaps: z.array(item(1_000)).max(20).default([]),
    requiredCorrections: z.array(item(1_000)).max(20).default([]),
  })
  .strict()
  .refine((input) => input.decision === 'accepted' || Boolean(input.feedback), {
    message: 'Requesting changes needs feedback that says what to correct.',
  })
  .refine(
    (input) =>
      input.decision !== 'accepted' ||
      !input.criteria.some((criterion) => criterion.status === 'not_met'),
    {
      message: 'An implementation with an unmet acceptance criterion cannot be accepted.',
    },
  )

export type HandoffReviewInput = z.input<typeof handoffReviewInputSchema>
export type ReviewCriterionAssessment = z.infer<typeof reviewCriterionAssessmentSchema>

export type HandoffReview = {
  id: string
  initiativeId: string
  handoffId: string
  revision: number
  runId: string | null
  reviewerConversationId: string
  decision: 'accepted' | 'changes_requested'
  feedback: string | null
  criteria: ReviewCriterionAssessment[]
  deficiencies: string[]
  verificationGaps: string[]
  requiredCorrections: string[]
  createdAt: string
}
