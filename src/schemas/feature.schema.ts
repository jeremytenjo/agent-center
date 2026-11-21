import { z } from 'zod'

import { decisionSchema } from './decision.schema'
import { discoverySchema, figmaReferenceSchema } from './discovery.schema'
import {
  evaluationDefinitionSchema,
  productionEvaluationDefinitionSchema,
  rubricSchema,
} from './evaluation.schema'
import { featureIdSchema } from './ids'
import {
  acceptanceCriterionSchema,
  flowSchema,
  requirementSchema,
  screenSchema,
  taskDefinitionSchema,
} from './task.schema'

export const featureStatusSchema = z.enum([
  'draft',
  'ready',
  'in_progress',
  'review',
  'verified',
  'completed',
])

export const featureDefinitionSchema = z
  .object({
    id: featureIdSchema,
    title: z.string(),
    status: featureStatusSchema.default('draft'),
    description: z.string(),
    discovery: discoverySchema,
    requirements: z.array(requirementSchema).default([]),
    acceptanceCriteria: z.array(acceptanceCriterionSchema).default([]),
    screens: z.array(screenSchema).default([]),
    flows: z.array(flowSchema).default([]),
    tasks: z.array(taskDefinitionSchema).default([]),
    rubrics: z.array(rubricSchema).default([]),
    evaluations: z.array(evaluationDefinitionSchema).default([]),
    productionEvaluations: z.array(productionEvaluationDefinitionSchema).default([]),
    decisions: z.array(decisionSchema).default([]),
    figma: figmaReferenceSchema.optional(),
    repositoryConstraints: z.array(z.string()).default([]),
    approval: z
      .object({
        proposedBy: z.string().optional(),
        proposedAt: z.string().optional(),
        requiredReviewers: z.array(z.string()).default([]),
        notes: z.string().optional(),
      })
      .strict()
      .default({ requiredReviewers: [] }),
    metadata: z
      .object({
        owners: z.array(z.string()).default([]),
        tags: z.array(z.string()).default([]),
        createdAt: z.string().optional(),
        updatedAt: z.string().optional(),
      })
      .strict()
      .default({ owners: [], tags: [] }),
  })
  .strict()

export type FeatureDefinition = z.infer<typeof featureDefinitionSchema>
export type FeatureDefinitionInput = z.input<typeof featureDefinitionSchema>
export type FeatureStatus = z.infer<typeof featureStatusSchema>
