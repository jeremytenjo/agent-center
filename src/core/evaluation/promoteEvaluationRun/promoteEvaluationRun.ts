import type { RegressionCase } from '../../../schemas/evaluation.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { FeatureManagerError, ERROR_CODES } from '../../errors/FeatureManagerError'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'

function nextCaseId(cases: RegressionCase[]): string {
  const highest = cases.reduce((current, item) => {
    const value = Number(item.caseId.slice(3))
    return Number.isInteger(value) ? Math.max(current, value) : current
  }, 0)
  return `RG-${String(highest + 1).padStart(2, '0')}`
}

export async function promoteEvaluationRun(props: {
  feature: FeatureDefinition
  stateFile: string
  runId: string
  promotedBy: string
  command: string
  caseId?: string
  title?: string
  expectedExitCode?: number
  timeoutMs?: number
  notes?: string
  now?: string
  expectedRevision?: number
}): Promise<{ state: FeatureState; regressionCase: RegressionCase }> {
  if (!props.promotedBy.trim()) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'A promoter name is required.',
    })
  }
  if (!props.command.trim()) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'A replay command is required so the regression case can run in CI.',
    })
  }

  const mutated = await mutateFeatureState({
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      const evaluationRun = state.evaluationRuns.find((run) => run.runId === props.runId)
      const productionRun = state.productionRuns.find((run) => run.runId === props.runId)
      const run = evaluationRun ?? productionRun
      if (!run) {
        throw new FeatureManagerError({
          code: ERROR_CODES.evaluationNotFound,
          message: `Run ${props.runId} does not exist in feature ${props.feature.id}.`,
        })
      }
      const ineligible =
        evaluationRun !== undefined
          ? evaluationRun.result === 'pass' || evaluationRun.result === 'pending'
          : productionRun?.outcomeAssessment === 'achieved' ||
            productionRun?.outcomeAssessment === 'pending'
      if (ineligible) {
        throw new FeatureManagerError({
          code: ERROR_CODES.invalidArguments,
          message: `Run ${props.runId} is not a failure. Only failing, partial, blocked, or inconclusive runs need a regression case.`,
        })
      }
      if (state.regressionCases.some((item) => item.sourceRunId === props.runId)) {
        throw new FeatureManagerError({
          code: ERROR_CODES.conflict,
          message: `Run ${props.runId} already has a regression case.`,
        })
      }

      const caseId = props.caseId ?? nextCaseId(state.regressionCases)
      if (!/^RG-\d{2,}$/.test(caseId)) {
        throw new FeatureManagerError({
          code: ERROR_CODES.invalidArguments,
          message: `Regression case id ${caseId} is invalid; use RG-01 style ids.`,
        })
      }
      if (state.regressionCases.some((item) => item.caseId === caseId)) {
        throw new FeatureManagerError({
          code: ERROR_CODES.conflict,
          message: `Regression case ${caseId} already exists.`,
        })
      }

      const evaluation = evaluationRun
        ? props.feature.evaluations.find((item) => item.id === evaluationRun.evaluationId)
        : undefined
      const productionEvaluation = productionRun
        ? props.feature.productionEvaluations.find(
            (item) => item.id === productionRun.productionEvaluationId,
          )
        : undefined
      if (evaluationRun && !evaluation) {
        throw new FeatureManagerError({
          code: ERROR_CODES.evaluationNotFound,
          message: `Evaluation ${evaluationRun.evaluationId} does not exist in feature ${props.feature.id}.`,
        })
      }
      if (productionRun && !productionEvaluation) {
        throw new FeatureManagerError({
          code: ERROR_CODES.evaluationNotFound,
          message: `Production evaluation ${productionRun.productionEvaluationId} does not exist in feature ${props.feature.id}.`,
        })
      }

      const observedResult =
        evaluationRun?.result ?? productionRun?.outcomeAssessment ?? 'unknown'
      const regressionCase: RegressionCase = {
        caseId,
        sourceRunId: props.runId,
        sourceKind: evaluationRun ? 'pre_release' : 'production',
        evaluationId:
          evaluationRun?.evaluationId ?? productionRun?.productionEvaluationId ?? '',
        title:
          props.title ??
          `${evaluationRun?.evaluationId ?? productionRun?.productionEvaluationId ?? props.runId} regression: ${observedResult}`,
        expectedBehavior:
          evaluation?.expectedOutcome ??
          (productionEvaluation ? `Reach target: ${productionEvaluation.target}` : ''),
        observedResult,
        planVersion: run.planVersion,
        ...(run.gitRevision ? { gitRevision: run.gitRevision } : {}),
        rubricVersions: evaluationRun?.rubricVersions ?? [],
        findings: evaluationRun?.findings ?? productionRun?.findings ?? [],
        evidence: evaluationRun?.evidence ?? productionRun?.evidence ?? [],
        promotedBy: props.promotedBy,
        promotedAt: props.now ?? new Date().toISOString(),
        replay: {
          command: props.command,
          expectedExitCode: props.expectedExitCode ?? 0,
          timeoutMs: props.timeoutMs ?? 120_000,
        },
        ...(props.notes ? { notes: props.notes } : {}),
      }
      if (!regressionCase.expectedBehavior) {
        throw new FeatureManagerError({
          code: ERROR_CODES.invalidArguments,
          message: `Run ${props.runId} has no expected behavior to preserve.`,
        })
      }

      return {
        state: {
          ...state,
          regressionCases: [...state.regressionCases, regressionCase],
        },
        result: regressionCase,
      }
    },
  })

  return { state: mutated.state, regressionCase: mutated.result }
}
