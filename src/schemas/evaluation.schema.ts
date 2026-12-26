import { z } from 'zod'

import {
  evaluationIdSchema,
  evidenceIdSchema,
  findingIdSchema,
  productionEvaluationIdSchema,
  productionRunIdSchema,
  regressionCaseIdSchema,
  requirementIdSchema,
  rubricCriterionIdSchema,
  rubricIdSchema,
  runIdSchema,
  taskIdSchema,
} from './ids'
import { figmaReferenceSchema } from './discovery.schema'

export const rubricCriterionSchema = z
  .object({
    id: rubricCriterionIdSchema,
    description: z.string(),
    expectation: z.string(),
    weight: z.number().positive().default(1),
    critical: z.boolean().default(false),
    evidenceRequired: z.array(z.string()).default([]),
    evaluationIds: z.array(evaluationIdSchema).default([]),
    requirementIds: z.array(requirementIdSchema).default([]),
  })
  .strict()

export const rubricSchema = z
  .object({
    id: rubricIdSchema,
    title: z.string(),
    description: z.string().optional(),
    version: z.number().int().positive().default(1),
    criteria: z.array(rubricCriterionSchema).default([]),
  })
  .strict()

export const evaluationMethodSchema = z.enum([
  'automated_test',
  'agent_review',
  'manual_review',
  'playwright',
  'figma_comparison',
  'agent_device',
  'analytics',
  'survey',
  'other',
])

export const evaluationDefinitionSchema = z
  .object({
    id: evaluationIdSchema,
    title: z.string(),
    description: z.string(),
    method: evaluationMethodSchema,
    requirements: z.array(requirementIdSchema).default([]),
    rubricCriteria: z.array(rubricCriterionIdSchema).default([]),
    taskIds: z.array(taskIdSchema).default([]),
    expectedOutcome: z.string(),
    evidenceRequired: z.array(z.string()).default([]),
    instructions: z.string().optional(),
    figma: figmaReferenceSchema.optional(),
  })
  .strict()

export const productionEvaluationDefinitionSchema = z
  .object({
    id: productionEvaluationIdSchema,
    title: z.string(),
    description: z.string(),
    outcomeId: z.string().optional(),
    metricName: z.string(),
    metricDescription: z.string(),
    measurementMethod: z.string(),
    dataSource: z.string(),
    baseline: z.string().optional(),
    target: z.string(),
    measurementWindow: z.string(),
    reviewer: z.string(),
    requirements: z.array(requirementIdSchema).default([]),
    rubricCriteria: z.array(rubricCriterionIdSchema).default([]),
    status: z
      .enum(['pending', 'measuring', 'measured', 'inconclusive'])
      .default('pending'),
  })
  .strict()

export const evaluationEvidenceSchema = z
  .object({
    id: evidenceIdSchema,
    type: z.enum(['screenshot', 'recording', 'log', 'url', 'file', 'manual']),
    description: z.string(),
    path: z.string().optional(),
    url: z.url().optional(),
  })
  .strict()

export const evaluationFindingSchema = z
  .object({
    id: findingIdSchema,
    severity: z.enum(['info', 'warning', 'error', 'critical']),
    description: z.string(),
    criterionId: rubricCriterionIdSchema.optional(),
    requirementId: requirementIdSchema.optional(),
    evidenceIds: z.array(evidenceIdSchema).default([]),
  })
  .strict()

export const evaluationResultSchema = z.enum([
  'pass',
  'fail',
  'partial',
  'blocked',
  'pending',
])

export const evaluationHarnessSchema = z
  .object({
    agent: z.string().optional(),
    provider: z.string().optional(),
    model: z.string().optional(),
    sessionId: z.string().optional(),
    traceId: z.string().optional(),
    attempt: z.number().int().positive().optional(),
    toolCallCount: z.number().int().nonnegative().optional(),
    retryCount: z.number().int().nonnegative().optional(),
    duplicateToolCallCount: z.number().int().nonnegative().optional(),
    latencyMs: z.number().nonnegative().optional(),
    contextTokens: z.number().int().nonnegative().optional(),
    stopReason: z.string().optional(),
  })
  .strict()

export const evaluationRunSchema = z
  .object({
    runId: runIdSchema,
    evaluationId: evaluationIdSchema,
    kind: z.literal('pre_release'),
    recordedAt: z.string(),
    evaluatedBy: z.string(),
    planVersion: z.string(),
    /** Hash of the evaluation definition the run used; it stays valid while that is unchanged. */
    evaluationVersion: z.string().optional(),
    rubricVersion: z.number().int().positive().optional(),
    rubricHash: z.string().optional(),
    rubricVersions: z
      .array(
        z
          .object({
            rubricId: rubricIdSchema,
            version: z.number().int().positive(),
            contentHash: z.string(),
            approved: z.boolean(),
          })
          .strict(),
      )
      .default([]),
    gitRevision: z.string().optional(),
    harness: evaluationHarnessSchema.optional(),
    result: evaluationResultSchema,
    score: z.number().min(0).max(1).optional(),
    findings: z.array(evaluationFindingSchema).default([]),
    evidence: z.array(evaluationEvidenceSchema).default([]),
    remediationTaskIds: z.array(taskIdSchema).default([]),
    notes: z.string().optional(),
  })
  .strict()

export const observedMetricSchema = z
  .object({
    name: z.string(),
    value: z.number(),
    unit: z.string().optional(),
    baseline: z.number().optional(),
    target: z.number().optional(),
    met: z.boolean().optional(),
  })
  .strict()

export const productionRunSchema = z
  .object({
    runId: productionRunIdSchema,
    productionEvaluationId: productionEvaluationIdSchema,
    kind: z.literal('production'),
    recordedAt: z.string(),
    recordedBy: z.string(),
    planVersion: z.string(),
    featureVersion: z.string().optional(),
    deploymentRevision: z.string().optional(),
    gitRevision: z.string().optional(),
    measurementStart: z.string(),
    measurementEnd: z.string(),
    metrics: z.array(observedMetricSchema).default([]),
    outcomeAssessment: z.enum(['achieved', 'not_achieved', 'inconclusive', 'pending']),
    findings: z.array(evaluationFindingSchema).default([]),
    evidence: z.array(evaluationEvidenceSchema).default([]),
    followUpDecision: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict()

export const regressionCaseSchema = z
  .object({
    caseId: regressionCaseIdSchema,
    sourceRunId: z.string().min(1),
    sourceKind: z.enum(['pre_release', 'production']),
    evaluationId: z.string().min(1),
    title: z.string().min(1),
    expectedBehavior: z.string().min(1),
    observedResult: z.string().min(1),
    planVersion: z.string().min(1),
    gitRevision: z.string().optional(),
    rubricVersions: z
      .array(
        z
          .object({
            rubricId: rubricIdSchema,
            version: z.number().int().positive(),
            contentHash: z.string(),
            approved: z.boolean(),
          })
          .strict(),
      )
      .default([]),
    findings: z.array(evaluationFindingSchema).default([]),
    evidence: z.array(evaluationEvidenceSchema).default([]),
    promotedBy: z.string().min(1),
    promotedAt: z.string().min(1),
    replay: z
      .object({
        command: z.string().min(1),
        expectedExitCode: z.number().int().default(0),
        timeoutMs: z.number().int().positive().default(120_000),
      })
      .strict()
      .optional(),
    notes: z.string().optional(),
  })
  .strict()

export type RubricCriterion = z.infer<typeof rubricCriterionSchema>
export type Rubric = z.infer<typeof rubricSchema>
export type RubricInput = z.input<typeof rubricSchema>
export type EvaluationDefinition = z.infer<typeof evaluationDefinitionSchema>
export type EvaluationDefinitionInput = z.input<typeof evaluationDefinitionSchema>
export type ProductionEvaluationDefinition = z.infer<
  typeof productionEvaluationDefinitionSchema
>
export type ProductionEvaluationDefinitionInput = z.input<
  typeof productionEvaluationDefinitionSchema
>
export type EvaluationEvidence = z.infer<typeof evaluationEvidenceSchema>
export type EvaluationFinding = z.infer<typeof evaluationFindingSchema>
export type EvaluationRun = z.infer<typeof evaluationRunSchema>
export type ProductionRun = z.infer<typeof productionRunSchema>
export type EvaluationResult = z.infer<typeof evaluationResultSchema>
export type EvaluationHarness = z.infer<typeof evaluationHarnessSchema>
export type RegressionCase = z.infer<typeof regressionCaseSchema>
