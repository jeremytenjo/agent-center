import type { AgentType } from '../../../schemas/agentType.schema'

/** Matches PERSONAL_DEFAULT_MODEL_ID: a type file without a model. */
const PERSONAL_DEFAULT_MODEL_ID = 'default'

/**
 * The model a custom type card shows. Project types are shared through git, so
 * a type can name a model this person has not connected; their new
 * conversations then start on their default model, and the card says so.
 */
export function customTypeModel(props: {
  type: AgentType
  models: { id: string; label: string; enabled: boolean }[]
}): { modelLabel: string; modelNote?: string } {
  if (props.type.defaultModelId === PERSONAL_DEFAULT_MODEL_ID)
    return { modelLabel: 'Your default model' }
  const model = props.models.find(
    (candidate) => candidate.id === props.type.defaultModelId,
  )
  const modelLabel = model?.label ?? props.type.defaultModelId
  if (model?.enabled || !props.models.length) return { modelLabel }
  return {
    modelLabel,
    modelNote: `${modelLabel} isn't connected for you, so new conversations start on your default model.`,
  }
}
