import type {
  AgentModelConfig,
  AgentModelTypeDefault,
} from '../../../../schemas/agentModel.schema'

/** A model's effort when it supports the requested one, else its own default. */
export function supportedEffort(props: {
  model: Pick<AgentModelConfig, 'efforts' | 'defaultEffort'>
  requested: string
}): string {
  const efforts = props.model.efforts?.length
    ? props.model.efforts
    : ['low', 'medium', 'high']
  if (efforts.includes(props.requested)) return props.requested
  if (props.model.defaultEffort && efforts.includes(props.model.defaultEffort))
    return props.model.defaultEffort
  return efforts[0]
}

/**
 * Each agent type's fallback list with only enabled models, each listed once,
 * at an effort the model supports. An empty list stays, so a project that
 * cleared its list stops inheriting one.
 */
export function normalizeTypeFallbacks(props: {
  models: AgentModelConfig[]
  typeFallbacks: Record<string, AgentModelTypeDefault[]> | undefined
}): { typeFallbacks: Record<string, AgentModelTypeDefault[]> } {
  const typeFallbacks: Record<string, AgentModelTypeDefault[]> = {}
  for (const [typeId, list] of Object.entries(props.typeFallbacks ?? {})) {
    const seen = new Set<string>()
    const entries = list.flatMap((entry) => {
      const model = props.models.find(
        (candidate) => candidate.id === entry.modelId && candidate.enabled,
      )
      if (!model || seen.has(model.id)) return []
      seen.add(model.id)
      return [
        {
          modelId: model.id,
          effort: supportedEffort({ model, requested: entry.effort }),
        },
      ]
    })
    typeFallbacks[typeId] = entries
  }
  return { typeFallbacks }
}
