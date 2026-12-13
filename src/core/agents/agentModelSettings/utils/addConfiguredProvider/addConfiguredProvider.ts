import type { AgentModelSettings } from '../../../../../schemas/agentModel.schema'

/** Records that the user configured a provider, keeping each provider once. */
export function addConfiguredProvider(props: {
  settings: AgentModelSettings
  providerName: string
}): AgentModelSettings {
  const current = props.settings.configuredProviders ?? []
  return {
    ...props.settings,
    configuredProviders: [...new Set([...current, props.providerName])],
  }
}
