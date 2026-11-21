import type { EvaluationResult } from '../../../schemas/evaluation.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'

export type ResolvedEvaluation = {
  id: string
  title: string
  kind: 'pre_release' | 'production'
  method: string
  expectedOutcome: string
  latestRun: FeatureState['evaluationRuns'][number] | null
  latestResult: EvaluationResult | 'not_run'
  runCount: number
  coversCriticalCriteria: boolean
  remediationTaskIds: string[]
}

export type ResolvedProductionEvaluation = {
  id: string
  title: string
  metricName: string
  target: string
  latestRun: FeatureState['productionRuns'][number] | null
  outcomeAssessment:
    | 'achieved'
    | 'not_achieved'
    | 'inconclusive'
    | 'pending'
    | 'not_measured'
  runCount: number
}

const RESULT_SEVERITY: Record<EvaluationResult | 'not_run', number> = {
  pass: 0,
  not_run: 1,
  pending: 2,
  partial: 3,
  blocked: 4,
  fail: 5,
}

export function resolveEvaluationStatus(props: {
  feature: FeatureDefinition
  state: FeatureState
}): {
  evaluations: ResolvedEvaluation[]
  productionEvaluations: ResolvedProductionEvaluation[]
  overall: EvaluationResult | 'not_run'
  hasCriticalFailure: boolean
  latestRunAt: string | null
} {
  const criticalCriteria = new Set(
    props.feature.rubrics.flatMap((rubric) =>
      rubric.criteria
        .filter((criterion) => criterion.critical)
        .map((criterion) => criterion.id),
    ),
  )

  const evaluations = props.feature.evaluations.map((evaluation) => {
    const runs = props.state.evaluationRuns
      .filter((run) => run.evaluationId === evaluation.id)
      .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt))
    const latestRun = runs.at(-1) ?? null
    return {
      id: evaluation.id,
      title: evaluation.title,
      kind: 'pre_release' as const,
      method: evaluation.method,
      expectedOutcome: evaluation.expectedOutcome,
      latestRun,
      latestResult: latestRun?.result ?? ('not_run' as const),
      runCount: runs.length,
      coversCriticalCriteria: evaluation.rubricCriteria.some((id) =>
        criticalCriteria.has(id),
      ),
      remediationTaskIds: latestRun?.remediationTaskIds ?? [],
    }
  })

  const productionEvaluations = props.feature.productionEvaluations.map((evaluation) => {
    const runs = props.state.productionRuns
      .filter((run) => run.productionEvaluationId === evaluation.id)
      .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt))
    const latestRun = runs.at(-1) ?? null
    return {
      id: evaluation.id,
      title: evaluation.title,
      metricName: evaluation.metricName,
      target: evaluation.target,
      latestRun,
      outcomeAssessment: latestRun?.outcomeAssessment ?? ('not_measured' as const),
      runCount: runs.length,
    }
  })

  const evaluatedResults = evaluations.map((evaluation) => evaluation.latestResult)
  const overall = evaluatedResults.reduce<EvaluationResult | 'not_run'>(
    (worst, result) =>
      RESULT_SEVERITY[result] > RESULT_SEVERITY[worst] ? result : worst,
    'pass',
  )
  const allRuns = [...props.state.evaluationRuns, ...props.state.productionRuns]
    .map((run) => run.recordedAt)
    .sort()

  return {
    evaluations,
    productionEvaluations,
    overall: evaluations.length === 0 ? 'not_run' : overall,
    hasCriticalFailure: evaluations.some(
      (evaluation) =>
        evaluation.coversCriticalCriteria &&
        evaluation.latestRun !== null &&
        evaluation.latestResult !== 'pass',
    ),
    latestRunAt: allRuns.at(-1) ?? null,
  }
}
