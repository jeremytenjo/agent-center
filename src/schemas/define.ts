import type { DecisionInput } from './decision.schema'
import type { FeatureDefinitionInput } from './feature.schema'
import type {
  EvaluationDefinitionInput,
  ProductionEvaluationDefinitionInput,
  RubricInput,
} from './evaluation.schema'
import type { ProjectConfigInput } from './projectConfig.schema'
import type { TaskDefinitionInput } from './task.schema'

/**
 * Identity helpers. They give feature definitions full TypeScript inference and
 * editor support without executing anything. Feature Manager statically parses
 * the object literal passed to them, then validates the result with Zod.
 */
export function defineFeature(props: FeatureDefinitionInput): FeatureDefinitionInput {
  return props
}

export function defineTask(props: TaskDefinitionInput): TaskDefinitionInput {
  return props
}

export function defineRubric(props: RubricInput): RubricInput {
  return props
}

export function defineEvaluation(
  props: EvaluationDefinitionInput,
): EvaluationDefinitionInput {
  return props
}

export function defineProductionEvaluation(
  props: ProductionEvaluationDefinitionInput,
): ProductionEvaluationDefinitionInput {
  return props
}

export function defineDecision(props: DecisionInput): DecisionInput {
  return props
}

export function defineAgentCenterConfig(
  props: ProjectConfigInput,
): ProjectConfigInput {
  return props
}
