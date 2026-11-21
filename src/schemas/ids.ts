import { z } from 'zod'

/**
 * Stable entity ID patterns. Keeping these in one module makes diagnostics and
 * cross-reference validation consistent across the UI, CLI, and MCP server.
 */
export const featureIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Feature ids must be lowercase kebab-case.')

export const taskIdSchema = z.string().regex(/^T-\d{2,}$/, 'Task ids look like T-01.')
export const requirementIdSchema = z
  .string()
  .regex(/^REQ-\d{2,}$/, 'Requirement ids look like REQ-01.')
export const acceptanceCriterionIdSchema = z
  .string()
  .regex(/^AC-\d{2,}$/, 'Acceptance criterion ids look like AC-01.')
export const screenIdSchema = z
  .string()
  .regex(/^SCR-\d{2,}$/, 'Screen ids look like SCR-01.')
export const flowIdSchema = z
  .string()
  .regex(/^FLOW-\d{2,}$/, 'Flow ids look like FLOW-01.')
export const assumptionIdSchema = z
  .string()
  .regex(/^AS-\d{2,}$/, 'Assumption ids look like AS-01.')
export const openQuestionIdSchema = z
  .string()
  .regex(/^Q-\d{2,}$/, 'Open question ids look like Q-01.')
export const userNeedIdSchema = z
  .string()
  .regex(/^UN-\d{2,}$/, 'User need ids look like UN-01.')
export const successMetricIdSchema = z
  .string()
  .regex(/^SM-\d{2,}$/, 'Success metric ids look like SM-01.')
export const businessOutcomeIdSchema = z
  .string()
  .regex(/^BO-\d{2,}$/, 'Business outcome ids look like BO-01.')
export const evidenceIdSchema = z
  .string()
  .regex(/^EV-\d{2,}$/, 'Evidence ids look like EV-01.')
export const decisionIdSchema = z
  .string()
  .regex(/^D-\d{2,}$/, 'Decision ids look like D-01.')
export const rubricIdSchema = z
  .string()
  .regex(/^RUB-\d{2,}$/, 'Rubric ids look like RUB-01.')
export const rubricCriterionIdSchema = z
  .string()
  .regex(/^RC-\d{2,}$/, 'Rubric criterion ids look like RC-01.')
export const evaluationIdSchema = z
  .string()
  .regex(/^E-\d{2,}$/, 'Evaluation ids look like E-01.')
export const productionEvaluationIdSchema = z
  .string()
  .regex(/^PE-\d{2,}$/, 'Production evaluation ids look like PE-01.')
export const runIdSchema = z
  .string()
  .regex(/^RUN-[A-Za-z0-9-]+$/, 'Run ids look like RUN-2026-01-01T00-00-00Z.')
export const regressionCaseIdSchema = z
  .string()
  .regex(/^RG-\d{2,}$/, 'Regression case ids look like RG-01.')
export const findingIdSchema = z
  .string()
  .regex(/^F-\d{2,}$/, 'Finding ids look like F-01.')
export const productionRunIdSchema = z
  .string()
  .regex(
    /^PRUN-[A-Za-z0-9-]+$/,
    'Production run ids look like PRUN-2026-01-01T00-00-00Z.',
  )
