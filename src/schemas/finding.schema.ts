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
  loaderUnsupportedExpression: 'AC100',
  loaderUnsupportedImport: 'AC101',
  loaderMissingModule: 'AC102',
  loaderMissingDefaultExport: 'AC103',
  loaderInvalidFeatureId: 'AC104',
  schemaInvalid: 'AC105',
  duplicateId: 'AC200',
  missingReference: 'AC201',
  circularTaskDependency: 'AC202',
  circularFileDependency: 'AC203',
  invalidScreenTransition: 'AC204',
  missingRequirementCoverage: 'AC205',
  missingAcceptanceCriterionCoverage: 'AC206',
  missingCriticalEvaluationCoverage: 'AC207',
  missingReusedFile: 'AC208',
  conflictingFileOwnership: 'AC209',
  invalidTaskState: 'AC210',
  stalePlanVersion: 'AC211',
  decisionContradiction: 'AC212',
  criticalUnvalidatedAssumption: 'AC213',
  missingApprovedSuccessCriteria: 'AC214',
  missingProblemStatement: 'AC215',
  missingTargetUsers: 'AC216',
  missingDesiredOutcome: 'AC217',
  requirementWithoutUserNeed: 'AC218',
  missingSuccessMetric: 'AC219',
  blockingOpenQuestion: 'AC220',
  plannedCreateFileExists: 'AC221',
  plannedModifyFileMissing: 'AC222',
  missingEvaluationDefinition: 'AC223',
  rubricApprovalMissing: 'AC224',
  rubricApprovalStale: 'AC225',
  planApprovalStale: 'AC226',
  missingAcceptanceCriteria: 'AC227',
  figmaReferenceIncomplete: 'AC228',
  emptyRubric: 'AC229',
  unapprovedDecision: 'AC230',
  supersededDecisionWithoutReplacement: 'AC231',
  unplannedDependency: 'AC232',
  taskMissingFiles: 'AC233',
  unverifiedDependency: 'AC234',
  evaluationWithoutRubricCriteria: 'AC235',
  productionEvaluationMissingTarget: 'AC236',
  repositoryBoundaryViolation: 'AC237',
  duplicateTaskFile: 'AC238',
  missingTasks: 'AC239',
  verifiedWithoutPassingEvaluation: 'AC240',
  evaluationRunMissingReference: 'AC241',
  draftOpenQuestion: 'AC242',
} as const

export type FindingCode = (typeof FINDING_CODES)[keyof typeof FINDING_CODES]
