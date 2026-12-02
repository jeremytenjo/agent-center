export const ERROR_CODES = {
  invalidArguments: 'E_INVALID_ARGUMENTS',
  featureNotFound: 'E_FEATURE_NOT_FOUND',
  taskNotFound: 'E_TASK_NOT_FOUND',
  evaluationNotFound: 'E_EVALUATION_NOT_FOUND',
  decisionNotFound: 'E_DECISION_NOT_FOUND',
  selectionNotFound: 'E_SELECTION_NOT_FOUND',
  validationFailed: 'E_VALIDATION_FAILED',
  planNotApproved: 'E_PLAN_NOT_APPROVED',
  planStale: 'E_PLAN_STALE',
  conflict: 'E_CONFLICT',
  taskNotReady: 'E_TASK_NOT_READY',
  taskClaimed: 'E_TASK_CLAIMED',
  taskScopeViolation: 'E_TASK_SCOPE_VIOLATION',
  verificationProfile: 'E_VERIFICATION_PROFILE',
  invalidTransition: 'E_INVALID_TRANSITION',
  staleVersion: 'E_STALE_VERSION',
  repositoryBoundary: 'E_REPOSITORY_BOUNDARY',
  featureScope: 'E_FEATURE_SCOPE',
  unsupportedDefinition: 'E_UNSUPPORTED_DEFINITION',
  missingEvidence: 'E_MISSING_EVIDENCE',
  database: 'E_DATABASE',
  internal: 'E_INTERNAL',
} as const

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

const EXIT_CODES: Record<ErrorCode, number> = {
  E_INVALID_ARGUMENTS: 2,
  E_FEATURE_NOT_FOUND: 3,
  E_TASK_NOT_FOUND: 3,
  E_EVALUATION_NOT_FOUND: 3,
  E_DECISION_NOT_FOUND: 3,
  E_SELECTION_NOT_FOUND: 3,
  E_VALIDATION_FAILED: 4,
  E_PLAN_NOT_APPROVED: 4,
  E_PLAN_STALE: 4,
  E_CONFLICT: 5,
  E_TASK_NOT_READY: 5,
  E_TASK_CLAIMED: 5,
  E_TASK_SCOPE_VIOLATION: 5,
  E_VERIFICATION_PROFILE: 4,
  E_INVALID_TRANSITION: 5,
  E_STALE_VERSION: 6,
  E_REPOSITORY_BOUNDARY: 7,
  E_FEATURE_SCOPE: 7,
  E_UNSUPPORTED_DEFINITION: 4,
  E_MISSING_EVIDENCE: 4,
  E_DATABASE: 8,
  E_INTERNAL: 1,
}

export class AgentCenterError extends Error {
  readonly code: ErrorCode
  readonly details?: Record<string, unknown>
  readonly exitCode: number

  constructor(props: {
    code: ErrorCode
    message: string
    details?: Record<string, unknown>
  }) {
    super(props.message)
    this.name = 'AgentCenterError'
    this.code = props.code
    this.details = props.details
    this.exitCode = EXIT_CODES[props.code]
  }

  toJSON(): {
    error: { code: ErrorCode; message: string; details?: Record<string, unknown> }
  } {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
    }
  }
}

export function isAgentCenterError(error: unknown): error is AgentCenterError {
  return error instanceof AgentCenterError
}
