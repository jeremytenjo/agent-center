import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import {
  deriveTaskRisk,
  type TaskRiskProfile,
} from '../../tasks/deriveTaskRisk/deriveTaskRisk'

export type TaskStopPolicy = {
  planVersion: string
  requiredEvaluationIds: string[]
  requiredEvidence: string[]
  risk: TaskRiskProfile
  finishWhen: string[]
  blockedWhen: string[]
  askHumanWhen: string[]
  review: {
    required: true
    rule: string
  }
  commands: {
    complete: string
    startReview: string
    block: string
  }
}

export function buildTaskStopPolicy(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  taskId: string
  /** The project's `features.highRiskPaths`; unset uses the default list. */
  highRiskPaths?: string[]
}): { stopPolicy: TaskStopPolicy } {
  const task = props.feature.tasks.find((candidate) => candidate.id === props.taskId)
  if (!task) {
    throw new Error(`Task ${props.taskId} does not exist in feature ${props.feature.id}.`)
  }

  const requirementIds = new Set([
    ...task.requirementIds,
    ...props.feature.acceptanceCriteria
      .filter((criterion) => task.acceptanceCriteria.includes(criterion.id))
      .flatMap((criterion) => criterion.requirementIds),
  ])
  const taskScoped = props.feature.evaluations.filter((evaluation) =>
    evaluation.taskIds.includes(task.id),
  )
  const requirementScoped = props.feature.evaluations.filter((evaluation) =>
    evaluation.requirements.some((id) => requirementIds.has(id)),
  )
  const evaluations =
    taskScoped.length > 0
      ? taskScoped
      : requirementScoped.length > 0
        ? requirementScoped
        : props.feature.evaluations
  const requiredEvaluationIds = evaluations.map((evaluation) => evaluation.id).sort()
  const requiredEvidence = [
    ...new Set(evaluations.flatMap((evaluation) => evaluation.evidenceRequired)),
  ].sort()
  const { risk } = deriveTaskRisk({ task, highRiskPaths: props.highRiskPaths })

  return {
    stopPolicy: {
      planVersion: props.planVersion,
      requiredEvaluationIds,
      requiredEvidence,
      risk,
      finishWhen: [
        `Every acceptance criterion is satisfied: ${task.acceptanceCriteria.join(', ') || '(none declared)'}.`,
        `Passing evaluation runs are recorded for this plan: ${requiredEvaluationIds.join(', ') || '(none declared)'}.`,
        `Required evidence is attached: ${requiredEvidence.join(', ') || '(none declared)'}.`,
        'No error or critical finding remains.',
        'A reviewer other than the implementer verifies the task.',
      ],
      blockedWhen: [
        'A dependency is not verified.',
        'A required file is missing or cannot be changed.',
        'A required decision or approval is unavailable.',
      ],
      askHumanWhen: [
        'The plan, acceptance criteria, or rubric needs to change.',
        'An irreversible or production action is required.',
      ],
      review: {
        required: true,
        rule: 'The implementer cannot verify their own task.',
      },
      commands: {
        complete: `npm run ac -- task complete ${task.id} --feature ${props.feature.id} --agent <agent> --session <session>`,
        startReview: `npm run ac -- task start-review ${task.id} --feature ${props.feature.id} --by <reviewer>`,
        block: `npm run ac -- task block ${task.id} --feature ${props.feature.id} --agent <agent> --reason <reason>`,
      },
    },
  }
}
