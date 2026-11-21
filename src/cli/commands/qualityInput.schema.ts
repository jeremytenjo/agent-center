import { z } from 'zod'

import {
  evaluationEvidenceSchema,
  evaluationFindingSchema,
  evaluationHarnessSchema,
  evaluationResultSchema,
  observedMetricSchema,
} from '../../schemas/evaluation.schema'
import {
  productionEvaluationIdSchema,
  runIdSchema,
  taskIdSchema,
} from '../../schemas/ids'

export const evaluationRecordInputSchema = z
  .object({
    evaluationId: z.string().regex(/^E-\d{2,}$/),
    result: evaluationResultSchema,
    evaluatedBy: z.string().min(1),
    score: z.number().min(0).max(1).optional(),
    findings: z.array(evaluationFindingSchema).default([]),
    evidence: z.array(evaluationEvidenceSchema).default([]),
    remediationTaskIds: z.array(taskIdSchema).default([]),
    notes: z.string().optional(),
    gitRevision: z.string().optional(),
    harness: evaluationHarnessSchema.optional(),
    runId: runIdSchema.optional(),
  })
  .strict()

export const productionRecordInputSchema = z
  .object({
    productionEvaluationId: productionEvaluationIdSchema,
    recordedBy: z.string().min(1),
    measurementStart: z.string().min(1),
    measurementEnd: z.string().min(1),
    metrics: z.array(observedMetricSchema).default([]),
    outcomeAssessment: z.enum(['achieved', 'not_achieved', 'inconclusive', 'pending']),
    findings: z.array(evaluationFindingSchema).default([]),
    evidence: z.array(evaluationEvidenceSchema).default([]),
    followUpDecision: z.string().optional(),
    notes: z.string().optional(),
    featureVersion: z.string().optional(),
    deploymentRevision: z.string().optional(),
    gitRevision: z.string().optional(),
    runId: z
      .string()
      .regex(/^PRUN-[A-Za-z0-9-]+$/)
      .optional(),
  })
  .strict()

export type EvaluationRecordInput = z.infer<typeof evaluationRecordInputSchema>
export type ProductionRecordInput = z.infer<typeof productionRecordInputSchema>
