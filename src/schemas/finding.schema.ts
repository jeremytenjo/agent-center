import { z } from 'zod'

export const findingSeveritySchema = z.enum(['error', 'warning', 'info'])
export const findingSourceSchema = z.enum([
  'loader',
  'schema',
  'discovery',
  'plan',
  'repository',
  'state',
  'approval',
])

export const findingSchema = z
  .object({
    code: z.string(),
    severity: findingSeveritySchema,
    source: findingSourceSchema,
    message: z.string(),
    featureId: z.string().optional(),
    entityType: z
      .enum([
        'feature',
        'discovery',
        'user_need',
        'evidence',
        'assumption',
        'open_question',
        'success_metric',
        'business_outcome',
        'requirement',
        'acceptance_criterion',
        'screen',
        'flow',
        'task',
        'file',
        'rubric',
        'rubric_criterion',
        'evaluation',
        'production_evaluation',
        'decision',
        'state',
      ])
      .optional(),
    entityId: z.string().optional(),
    hint: z.string().optional(),
    file: z.string().optional(),
    line: z.number().int().positive().optional(),
  })
  .strict()

export type Finding = z.infer<typeof findingSchema>
export type FindingSeverity = z.infer<typeof findingSeveritySchema>
export type FindingSource = z.infer<typeof findingSourceSchema>

/**
 * Stable finding codes. These are part of the CLI/MCP contract: agents should
 * branch on the code, not on message text.
 */
export const FINDING_CODES = {
  loaderUnsupportedExpression: 'FM100',
  loaderUnsupportedImport: 'FM101',
  loaderMissingModule: 'FM102',
  loaderMissingDefaultExport: 'FM103',
  loaderInvalidFeatureId: 'FM104',
  schemaInvalid: 'FM105',
  duplicateId: 'FM200',
  missingReference: 'FM201',
  circularTaskDependency: 'FM202',
  circularFileDependency: 'FM203',
  invalidScreenTransition: 'FM204',
  missingRequirementCoverage: 'FM205',
  missingAcceptanceCriterionCoverage: 'FM206',
  missingCriticalEvaluationCoverage: 'FM207',
  missingReusedFile: 'FM208',
  conflictingFileOwnership: 'FM209',
  invalidTaskState: 'FM210',
  stalePlanVersion: 'FM211',
  decisionContradiction: 'FM212',
  criticalUnvalidatedAssumption: 'FM213',
  missingApprovedSuccessCriteria: 'FM214',
  missingProblemStatement: 'FM215',
  missingTargetUsers: 'FM216',
  missingDesiredOutcome: 'FM217',
  requirementWithoutUserNeed: 'FM218',
  missingSuccessMetric: 'FM219',
  blockingOpenQuestion: 'FM220',
  plannedCreateFileExists: 'FM221',
  plannedModifyFileMissing: 'FM222',
  missingEvaluationDefinition: 'FM223',
  rubricApprovalMissing: 'FM224',
  rubricApprovalStale: 'FM225',
  planApprovalStale: 'FM226',
  missingAcceptanceCriteria: 'FM227',
  figmaReferenceIncomplete: 'FM228',
  emptyRubric: 'FM229',
  unapprovedDecision: 'FM230',
  supersededDecisionWithoutReplacement: 'FM231',
  unplannedDependency: 'FM232',
  taskMissingFiles: 'FM233',
  unverifiedDependency: 'FM234',
  evaluationWithoutRubricCriteria: 'FM235',
  productionEvaluationMissingTarget: 'FM236',
  repositoryBoundaryViolation: 'FM237',
  duplicateTaskFile: 'FM238',
  missingTasks: 'FM239',
  verifiedWithoutPassingEvaluation: 'FM240',
  evaluationRunMissingReference: 'FM241',
  draftOpenQuestion: 'FM242',
} as const

export type FindingCode = (typeof FINDING_CODES)[keyof typeof FINDING_CODES]
