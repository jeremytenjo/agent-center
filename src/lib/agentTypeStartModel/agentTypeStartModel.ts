import { connectedModelFor } from '../agentModels'

/**
 * The model and effort a new conversation of one agent type starts with: the
 * type's settings default, then the settings default for a built-in type, then
 * the type's own default, resolved to a connected model. Built-in types ship a
 * fixed model that need not be the one the person chose. The server starts
 * conversations with it and the settings page shows it, so they cannot differ.
 */
export function agentTypeStartModel(props: {
  settings: {
    models: { id: string; enabled: boolean; efforts?: string[]; defaultEffort?: string }[]
    defaultModelId: string
    defaultEffort: string
    typeDefaults: Record<string, { modelId?: string; effort?: string } | undefined>
  }
  type: { id: string; builtIn?: boolean; defaultModelId: string; defaultEffort: string }
}): { start: { modelId: string; effort: string } } {
  const override = props.settings.typeDefaults[props.type.id]
  const base = props.type.builtIn
    ? { modelId: props.settings.defaultModelId, effort: props.settings.defaultEffort }
    : { modelId: props.type.defaultModelId, effort: props.type.defaultEffort }
  const requested = {
    modelId: override?.modelId ?? base.modelId,
    effort: override?.effort ?? base.effort,
  }
  return {
    start:
      connectedModelFor({
        models: props.settings.models,
        defaultModelId: props.settings.defaultModelId,
        defaultEffort: props.settings.defaultEffort,
        ...requested,
      }) ?? requested,
  }
}
