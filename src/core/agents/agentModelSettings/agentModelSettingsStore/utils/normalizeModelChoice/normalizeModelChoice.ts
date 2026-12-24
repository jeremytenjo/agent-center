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
 * The model that answers Ask Agent Center questions. It runs Claude Code over
 * the Agent Center source, so only Claude models qualify; without a choice it
 * is Haiku, the fastest. With no Claude model it keeps the default, and asking
 * explains that Claude must be connected.
 */
export function guideModelChoice(props: {
  requested: string | undefined
  selectable: AgentModelConfig[]
  fallbackModelId: string
}): { modelId: string } {
  const claude = props.selectable.filter((model) => model.runtime === 'claude')
  const chosen =
    claude.find((model) => model.id === props.requested) ??
    claude.find((model) => /haiku/i.test(model.model)) ??
    claude[0]
  return { modelId: chosen?.id ?? props.fallbackModelId }
}

/** Haiku at medium effort answers Ask Agent Center questions unless the person chose otherwise. */
export const GUIDE_DEFAULT_EFFORT = 'medium'
