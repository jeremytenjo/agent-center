import type { AgentModelConfig } from '../../../../../../schemas/agentModel.schema'

/** The requested effort when the model supports it, else the model's default, medium or its first. */
export function normalizedEffort(props: {
  model: Pick<AgentModelConfig, 'efforts' | 'defaultEffort'> | undefined
  requested: string
}): string {
  const efforts = props.model?.efforts?.length
    ? props.model.efforts
    : ['low', 'medium', 'high']
  if (efforts.includes(props.requested)) return props.requested
  if (props.model?.defaultEffort && efforts.includes(props.model.defaultEffort))
    return props.model.defaultEffort
  return efforts.includes('medium') ? 'medium' : (efforts[0] ?? 'medium')
}

/**
 * The model that answers Ask Agent Center questions: any enabled model the
 * person chose. Without a choice it is Haiku, the fastest, when Claude is
 * connected, and otherwise the default model.
 */
export function guideModelChoice(props: {
  requested: string | undefined
  selectable: AgentModelConfig[]
  fallbackModelId: string
}): { modelId: string } {
  const chosen =
    props.selectable.find((model) => model.id === props.requested) ??
    props.selectable.find(
      (model) => model.runtime === 'claude' && /haiku/i.test(model.model),
    )
  return { modelId: chosen?.id ?? props.fallbackModelId }
}

/** Haiku at medium effort answers Ask Agent Center questions unless the person chose otherwise. */
export const GUIDE_DEFAULT_EFFORT = 'medium'
