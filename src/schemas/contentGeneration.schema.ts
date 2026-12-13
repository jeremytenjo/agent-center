import { z } from 'zod'
import {
  contentCategorySchema,
  contentIdSchema,
  contentFieldsSchema,
} from './content.schema'
import { featureIdSchema } from './ids'
import { knowledgeContextId } from './knowledge.schema'
import { writingContextInput } from './writing.schema'

export const generationDigest = z.string().regex(/^[0-9a-f]{64}$/)
export const opportunityStatus = z.enum([
  'suggested',
  'selected',
  'dismissed',
  'deferred',
  'converted',
  'archived',
])
export const generationFormats = [
  ['x-post', 'X post'],
  ['x-thread', 'X thread'],
  ['article', 'Technical article'],
  ['development-update', 'Development update'],
  ['linkedin-post', 'LinkedIn post'],
  ['announcement', 'Product announcement'],
  ['feature-showcase', 'Feature showcase'],
  ['technical-discovery', 'Technical discovery'],
  ['tutorial', 'Tutorial'],
  ['development-recap', 'Development recap'],
  ['release-note', 'Customer changelog'],
] as const

const revision = contentFieldsSchema.shape.revisions.unwrap().element
export const generationSources = z.strictObject({
  opportunityIds: z.array(generationDigest).max(8).default([]),
  contextIds: z.array(knowledgeContextId).max(8).default([]),
  recordIds: z.array(generationDigest).max(16).default([]),
  featureIds: z.array(featureIdSchema).max(8).default([]),
  conversationId: z.string().trim().min(1).max(240).optional(),
  revisions: z.array(revision).max(30).default([]),
  range: z.strictObject({ from: revision, to: revision }).optional(),
  mergeReview: contentIdSchema.optional(),
  mergeReviews: z.array(contentIdSchema).max(8).optional(),
  recap: z.boolean().optional(),
  contentId: contentIdSchema.optional(),
  topic: z.string().trim().min(1).max(500).optional(),
  release: contentFieldsSchema.shape.release
    .unwrap()
    .pick({
      identifier: true,
      releaseEvidence: true,
      deploymentEvidence: true,
    })
    .optional(),
})

export const generationInput = z.strictObject({
  sources: generationSources,
  category: contentCategorySchema,
  writing: writingContextInput.pick({
    profileId: true,
    profileVersion: true,
    strategyId: true,
    strategyVersion: true,
    format: true,
    audience: true,
  }),
  modelId: z.string().min(1).max(160),
  instructions: z.string().max(2400).default(''),
  revise: z.uuid().optional(),
  revisionText: z.string().max(16000).optional(),
})
export type GenerationInput = z.output<typeof generationInput>

export const generationOutput = z.strictObject({
  title: z.string().trim().min(1).max(240),
  titleCitations: z.array(z.string().max(100)).max(8),
  blocks: z
    .array(
      z.strictObject({
        markdown: z.string().trim().min(1).max(3500),
        kind: z.enum(['factual', 'inference', 'editorial']),
        citations: z
          .array(
            z.strictObject({
              source: z.string().max(100),
              quote: z.string().trim().min(1).max(500),
            }),
          )
          .max(8),
      }),
    )
    .min(1)
    .max(24),
  media: z.array(z.string().trim().min(1).max(240)).max(6),
  editorialNotes: z.array(z.string().trim().min(1).max(300)).max(8),
})

export type GenerationOutput = z.output<typeof generationOutput>
export type ClaimStatus =
  | 'supported'
  | 'inferred'
  | 'unsupported'
  | 'contradictory'
  | 'human-review'
export type GenerationFact = {
  id: string
  text: string
  provenance: string
  kind: 'knowledge' | 'revision' | 'milestone' | 'editorial' | 'release' | 'deployment'
  completeness?: string
}

export type GenerationFactSource = {
  id: string
  references: string[]
  record?: { title: string; body: string; occurredAt?: string }
}
