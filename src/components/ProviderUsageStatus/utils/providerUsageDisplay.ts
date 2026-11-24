import type { ProviderUsage } from '../../../core/agents/providerUsage/providerUsage'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../../schemas/agentModel.schema'

export function selectUsageProviders(props: { settings: AgentModelSettingsView }): {
  models: AgentModelSummary[]
} {
  const providers = new Map<string, AgentModelSummary>()
  props.settings.models
    .filter((model) => model.enabled)
    .forEach((model) => {
      if (
        !providers.has(model.providerName) ||
        props.settings.providerDefaults[model.providerName] === model.id
      )
        providers.set(model.providerName, model)
    })
  return { models: [...providers.values()] }
}

export function formatProviderUsage(props: { usage: ProviderUsage }): { text: string } {
  if (props.usage.kind === 'balance')
    return {
      text: props.usage.balances
        .map((balance) => `${balance.total} ${balance.currency} left`)
        .join(' · '),
    }
  return {
    text:
      props.usage.windows
        .filter((window) => window.minutes !== 10080)
        .map((window) => {
          const period =
            window.minutes % 60 === 0
              ? `${window.minutes / 60}-hour`
              : `${window.minutes}-minute`
          return `${period} ${Math.max(0, Math.min(100, Math.round(100 - window.usedPercent)))}% left`
        })
        .join(' · ') || 'Usage unavailable',
  }
}
