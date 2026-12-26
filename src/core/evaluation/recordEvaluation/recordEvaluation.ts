import { hashContent } from '../../version/computePlanVersion/computePlanVersion'
import { randomUUID } from 'node:crypto'

import type {
  EvaluationEvidence,
  EvaluationFinding,
  EvaluationHarness,
  EvaluationResult,
  ProductionRun,
} from '../../../schemas/evaluation.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { resolveRubrics } from '../../rubrics/resolveRubrics/resolveRubrics'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'

function makeRunId(props: {
  prefix: 'RUN' | 'PRUN'
  at: string
  requested?: string
}): string {
  if (props.requested) return props.requested
  const timestamp = props.at.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z')
  return `${props.prefix}-${timestamp}-${randomUUID().slice(0, 6)}`
}

export async function recordEvaluation(props: {
  feature: FeatureDefinition
  stateFile: string
  planVersion: string
  evaluationId: string
  result: EvaluationResult
  evaluatedBy: string
  score?: number
  findings?: EvaluationFinding[]
  evidence?: EvaluationEvidence[]
  remediationTaskIds?: string[]
  notes?: string
  gitRevision?: string
  harness?: EvaluationHarness
  runId?: string
  now?: string
  expectedRevision?: number
}): Promise<{ state: FeatureState; run: FeatureState['evaluationRuns'][number] }> {
  const evaluation = props.feature.evaluations.find(
    (candidate) => candidate.id === props.evaluationId,
  )
  if (!evaluation) {
    throw new AgentCenterError({
      code: ERROR_CODES.evaluationNotFound,
      message: `Evaluation ${props.evaluationId} does not exist in feature ${props.feature.id}.`,
      details: { evaluationId: props.evaluationId },
    })
  }
  if (!props.evaluatedBy.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'An evaluator name is required.',
    })
  }
  const findings = props.findings ?? []
  const evidence = props.evidence ?? []
  if (
    props.result === 'pass' &&
    evaluation.evidenceRequired.length > 0 &&
    evidence.length === 0
  ) {
    throw new AgentCenterError({
      code: ERROR_CODES.missingEvidence,
      message: `Evaluation ${evaluation.id} requires evidence (${evaluation.evidenceRequired.join(', ')}); a passing result cannot be recorded without it.`,
      details: { evidenceRequired: evaluation.evidenceRequired },
    })
  }
  if (
    props.result === 'pass' &&
    findings.some(
      (finding) => finding.severity === 'error' || finding.severity === 'critical',
    )
  ) {
    throw new AgentCenterError({
      code: ERROR_CODES.validationFailed,
      message: `Evaluation ${evaluation.id} cannot pass while it records error or critical findings.`,
      details: { findings },
    })
  }
  const remediationTaskIds = props.remediationTaskIds ?? []
  const missingRemediation = remediationTaskIds.filter(
    (taskId) => !props.feature.tasks.some((task) => task.id === taskId),
  )
  if (missingRemediation.length > 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.taskNotFound,
      message: `Evaluation findings reference unknown remediation tasks: ${missingRemediation.join(', ')}.`,
    })
  }

  const at = props.now ?? new Date().toISOString()
  const runId = makeRunId({ prefix: 'RUN', at, requested: props.runId })

  const mutated = await mutateFeatureState({
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      if (state.evaluationRuns.some((run) => run.runId === runId)) {
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: `Evaluation run ${runId} already exists.`,
        })
      }
      const rubrics = resolveRubrics({ feature: props.feature, state })
      const rubricVersions = evaluation.rubricCriteria
        .map((criterionId) => {
          const resolved = rubrics.rubrics.find((rubric) =>
            rubric.criteria.some((criterion) => criterion.id === criterionId),
          )
          if (!resolved) return null
          return {
            rubricId: resolved.rubric.id,
            version: resolved.rubric.version,
            contentHash: resolved.contentHash,
            approved: resolved.approved,
          }
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
      const uniqueRubricVersions = rubricVersions.filter(
        (version, index, all) =>
          all.findIndex((candidate) => candidate.rubricId === version.rubricId) === index,
      )
      const first = uniqueRubricVersions[0]

      const run: FeatureState['evaluationRuns'][number] = {
        runId,
        evaluationId: evaluation.id,
        kind: 'pre_release',
        recordedAt: at,
        evaluatedBy: props.evaluatedBy,
        planVersion: props.planVersion,
        evaluationVersion: hashContent({ value: evaluation }),
        ...(first ? { rubricVersion: first.version, rubricHash: first.contentHash } : {}),
        rubricVersions: uniqueRubricVersions,
        ...(props.gitRevision ? { gitRevision: props.gitRevision } : {}),
        ...(props.harness ? { harness: props.harness } : {}),
        result: props.result,
        ...(props.score !== undefined ? { score: props.score } : {}),
        findings,
        evidence,
        remediationTaskIds,
        ...(props.notes ? { notes: props.notes } : {}),
      }
      return {
        state: { ...state, evaluationRuns: [...state.evaluationRuns, run] },
        result: run,
      }
    },
  })

  return { state: mutated.state, run: mutated.result }
}

export async function recordProductionRun(props: {
  feature: FeatureDefinition
  stateFile: string
  planVersion: string
  productionEvaluationId: string
  recordedBy: string
  measurementStart: string
  measurementEnd: string
  metrics: ProductionRun['metrics']
  outcomeAssessment: ProductionRun['outcomeAssessment']
  findings?: EvaluationFinding[]
  evidence?: EvaluationEvidence[]
  followUpDecision?: string
  notes?: string
  featureVersion?: string
  deploymentRevision?: string
  gitRevision?: string
  runId?: string
  now?: string
  expectedRevision?: number
}): Promise<{ state: FeatureState; run: ProductionRun }> {
  const evaluation = props.feature.productionEvaluations.find(
    (candidate) => candidate.id === props.productionEvaluationId,
  )
  if (!evaluation) {
    throw new AgentCenterError({
      code: ERROR_CODES.evaluationNotFound,
      message: `Production evaluation ${props.productionEvaluationId} does not exist in feature ${props.feature.id}.`,
      details: { productionEvaluationId: props.productionEvaluationId },
    })
  }
  if (!props.recordedBy.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A recorder name is required for a production evaluation run.',
    })
  }
  if (
    new Date(props.measurementEnd).getTime() < new Date(props.measurementStart).getTime()
  ) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Production measurement end must be after its start.',
    })
  }
  const evidence = props.evidence ?? []
  const metrics = props.metrics ?? []
  if (
    (props.outcomeAssessment === 'achieved' ||
      props.outcomeAssessment === 'not_achieved') &&
    metrics.length === 0 &&
    evidence.length === 0
  ) {
    throw new AgentCenterError({
      code: ERROR_CODES.missingEvidence,
      message:
        'A production outcome assessment requires observed metrics or supporting evidence. Do not claim outcomes without observed data.',
    })
  }

  const at = props.now ?? new Date().toISOString()
  const runId = makeRunId({ prefix: 'PRUN', at, requested: props.runId })

  const mutated = await mutateFeatureState({
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      if (state.productionRuns.some((run) => run.runId === runId)) {
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: `Production run ${runId} already exists.`,
        })
      }
      const run: ProductionRun = {
        runId,
        productionEvaluationId: evaluation.id,
        kind: 'production',
        recordedAt: at,
        recordedBy: props.recordedBy,
        planVersion: props.planVersion,
        ...(props.featureVersion ? { featureVersion: props.featureVersion } : {}),
        ...(props.deploymentRevision
          ? { deploymentRevision: props.deploymentRevision }
          : {}),
        ...(props.gitRevision ? { gitRevision: props.gitRevision } : {}),
        measurementStart: props.measurementStart,
        measurementEnd: props.measurementEnd,
        metrics,
        outcomeAssessment: props.outcomeAssessment,
        findings: props.findings ?? [],
        evidence,
        ...(props.followUpDecision ? { followUpDecision: props.followUpDecision } : {}),
        ...(props.notes ? { notes: props.notes } : {}),
      }
      return {
        state: { ...state, productionRuns: [...state.productionRuns, run] },
        result: run,
      }
    },
  })

  return { state: mutated.state, run: mutated.result }
}
