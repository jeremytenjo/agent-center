import { z } from 'zod'
import type { TextModel } from './textModel.schema'
import { featureIdSchema } from './ids'

export const knowledgeTypes = [
  'intent',
  'problem',
  'requirement',
  'decision',
  'discovery',
  'experiment',
  'solution',
  'implementation-outcome',
  'lesson',
  'milestone',
  'limitation',
  'unresolved-question',
] as const
export const knowledgeTypeSchema = z.enum(knowledgeTypes)
export const knowledgeConfidenceSchema = z.enum(['high', 'medium', 'low'])
export const knowledgeCompletenessSchema = z.enum([
  'recorded',
  'complete_observed_window',
  'partially_captured',
  'historically_reconstructed',
  'pending_reconciliation',
  'truncated',
  'missing',
  'ambiguous-git',
])
export const knowledgeContextId = z.union([
  z.uuid(),
  z.string().regex(/^feature:[a-z0-9]+(?:-[a-z0-9]+)*$/),
])
export const developmentKnowledgeContextSchema = z.object({
  id: knowledgeContextId,
  projectId: z.string(),
  title: z.string().min(1).max(160),
  featureId: featureIdSchema.optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export const knowledgeSourceSchema = z
  .object({
    kind: z.enum([
      'feature',
      'approval',
      'verification',
      'evaluation',
      'merge',
      'archive',
      'message',
      'git',
    ]),
    reference: z.string().min(1).max(1200),
    conversationId: z.string().max(512).optional(),
    conversationFeatureId: z.string().optional(),
    sessionId: z.string().optional(),
    revision: z.string().optional(),
    completeness: knowledgeCompletenessSchema,
    currentCompleteness: knowledgeCompletenessSchema.optional(),
    capture: z
      .object({ source: z.string().max(512), id: z.string().max(512) })
      .strict()
      .optional(),
    association: z.enum(['user-confirmed', 'explicit', 'observed']).optional(),
    role: z.enum(['user', 'agent']).optional(),
    occurredAt: z.string().optional(),
  })
  .strict()

export const knowledgeClaimSchema = z
  .object({
    type: knowledgeTypeSchema,
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(1200),
  })
  .strict()

export const knowledgeModelOutputSchema = z
  .object({
    claims: z
      .array(
        knowledgeClaimSchema.extend({
          citations: z
            .array(
              z
                .object({
                  sourceId: z.string().min(1).max(100),
                  quote: z.string().trim().min(1).max(500),
                })
                .strict(),
            )
            .min(1)
            .max(24),
          interpretation: z.enum(['request', 'proposal', 'inference']),
          confidence: z.enum(['medium', 'low']),
        }),
      )
      .max(24),
  })
  .strict()

export const knowledgeRecordSchema = knowledgeClaimSchema.extend({
  id: z.string(),
  projectId: z.string(),
  contextId: z.string(),
  featureId: z.string().optional(),
  confidence: knowledgeConfidenceSchema,
  provenance: z.enum([
    'recorded',
    'approved',
    'verified',
    'explicit-request',
    'proposed',
    'inferred',
  ]),
  status: z.enum(['active', 'superseded']),
  supersededBy: z.string().optional(),
  sources: z.array(knowledgeSourceSchema).min(1),
  occurredAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  processing: z.object({
    operation: z.enum(['projection', 'extraction', 'consolidation']),
    model: z.string().optional(),
    provider: z.string().optional(),
    version: z.number(),
  }),
})

export type DevelopmentKnowledgeContext = z.infer<
  typeof developmentKnowledgeContextSchema
>
export type KnowledgeClaim = z.infer<typeof knowledgeClaimSchema>
export type KnowledgeRecord = z.infer<typeof knowledgeRecordSchema>
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>
export type KnowledgeCompleteness = z.infer<typeof knowledgeCompletenessSchema>
export type KnowledgeModelOutput = z.infer<typeof knowledgeModelOutputSchema>
export type KnowledgeModel = (props: {
  operation: 'extraction' | 'consolidation'
  prompt: string
}) => ReturnType<TextModel>
