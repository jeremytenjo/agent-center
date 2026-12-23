import type { AgentModelSettingsView } from '../../../../../../schemas/agentModel.schema'

/** Effort options supported by a conversation's selected model. */
export function effortsFor(props: {
  settings: AgentModelSettingsView | undefined
  modelId: string
}): string[] {
  const model = props.settings?.models.find((candidate) => candidate.id === props.modelId)
  return model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
}

/** Keeps the current effort if valid for the model, otherwise picks its default. */
export function nextEffortFor(props: {
  settings: AgentModelSettingsView | undefined
  modelId: string
  current: string
}): string {
  const efforts = effortsFor(props)
  if (efforts.includes(props.current)) return props.current
  const model = props.settings?.models.find((candidate) => candidate.id === props.modelId)
  if (model?.defaultEffort && efforts.includes(model.defaultEffort))
    return model.defaultEffort
  return efforts[0]
}
