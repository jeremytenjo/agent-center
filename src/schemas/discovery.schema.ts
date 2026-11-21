import { z } from 'zod'

import {
  assumptionIdSchema,
  businessOutcomeIdSchema,
  evidenceIdSchema,
  openQuestionIdSchema,
  successMetricIdSchema,
  userNeedIdSchema,
} from './ids'

export const figmaReferenceSchema = z
  .object({
    fileKey: z.string().optional(),
    nodeId: z.string().optional(),
    nodeName: z.string().optional(),
    url: z.url().optional(),
  })
  .strict()

export const evidenceSchema = z
  .object({
    id: evidenceIdSchema,
    description: z.string(),
    source: z.string(),
    type: z.enum([
      'interview',
      'research',
      'analytics',
      'support',
      'observation',
      'other',
    ]),
    collectedAt: z.string().optional(),
    link: z.url().optional(),
    notes: z.string().optional(),
  })
  .strict()

export const assumptionSchema = z
  .object({
    id: assumptionIdSchema,
    description: z.string(),
    status: z.enum(['unvalidated', 'validated', 'invalidated']),
    impact: z.enum(['critical', 'moderate', 'low']).default('moderate'),
    validationPlan: z.string().optional(),
  })
  .strict()

export const openQuestionSchema = z
  .object({
    id: openQuestionIdSchema,
    question: z.string(),
    status: z.enum(['open', 'resolved']).default('open'),
    blocking: z.boolean().default(false),
    answer: z.string().optional(),
    resolvedBy: z.string().optional(),
    resolvedAt: z.string().optional(),
  })
  .strict()

export const userNeedSchema = z
  .object({
    id: userNeedIdSchema,
    description: z.string(),
    role: z.string().optional(),
    painPoint: z.string().optional(),
  })
  .strict()

export const successMetricSchema = z
  .object({
    id: successMetricIdSchema,
    name: z.string(),
    description: z.string(),
    type: z.enum(['product', 'business', 'quality']).default('product'),
    target: z.string().optional(),
    unit: z.string().optional(),
    measurement: z.string().optional(),
  })
  .strict()

export const businessOutcomeSchema = z
  .object({
    id: businessOutcomeIdSchema,
    description: z.string(),
    metricId: successMetricIdSchema.optional(),
  })
  .strict()

export const discoverySchema = z
  .object({
    problem: z.string(),
    targetUsers: z.array(z.string()).default([]),
    userNeeds: z.array(userNeedSchema).default([]),
    desiredOutcome: z.string(),
    businessOutcomes: z.array(businessOutcomeSchema).default([]),
    evidence: z.array(evidenceSchema).default([]),
    assumptions: z.array(assumptionSchema).default([]),
    openQuestions: z.array(openQuestionSchema).default([]),
    constraints: z.array(z.string()).default([]),
    nonGoals: z.array(z.string()).default([]),
    successMetrics: z.array(successMetricSchema).default([]),
  })
  .strict()

export type FigmaReference = z.infer<typeof figmaReferenceSchema>
export type Evidence = z.infer<typeof evidenceSchema>
export type Assumption = z.infer<typeof assumptionSchema>
export type OpenQuestion = z.infer<typeof openQuestionSchema>
export type UserNeed = z.infer<typeof userNeedSchema>
export type SuccessMetric = z.infer<typeof successMetricSchema>
export type BusinessOutcome = z.infer<typeof businessOutcomeSchema>
export type Discovery = z.infer<typeof discoverySchema>
