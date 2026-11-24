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
    .filter((model) => model.enabled && model.ready)
    .forEach((model) => {
      if (
        !providers.has(model.providerName) ||
        props.settings.providerDefaults[model.providerName] === model.id
      )
        providers.set(model.providerName, model)
    })
  return { models: [...providers.values()] }
}

export function hasConfiguredProvider(props: { settings: AgentModelSettingsView }): {
  configured: boolean
} {
  return {
    configured: props.settings.models.some((model) => model.enabled && model.ready),
  }
}

/** A short countdown for a usage window that has no use left. */
export function formatResetCountdown(props: { resetsAt: number; now: number }): string {
  const remaining = props.resetsAt * 1000 - props.now
  if (remaining <= 60_000) return 'under a minute'
  const totalMinutes = Math.ceil(remaining / 60_000)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const totalHours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (totalHours < 24) return minutes ? `${totalHours}h ${minutes}m` : `${totalHours}h`
  const days = Math.floor(totalHours / 24)
  const hours = totalHours % 24
  return hours ? `${days}d ${hours}h` : `${days}d`
}

export function formatProviderUsage(props: { usage: ProviderUsage; now?: number }): {
  text: string
} {
  if (props.usage.kind === 'balance')
    return {
      text: props.usage.balances
        .map((balance) => `${balance.total} ${balance.currency} left`)
        .join(' · '),
    }
  const now = props.now ?? Date.now()
  return {
    text:
      props.usage.windows
        .filter((window) => window.minutes !== 10080)
        .map((window) => {
          const period =
            window.minutes % 60 === 0
              ? `${window.minutes / 60}-hour`
              : `${window.minutes}-minute`
          const remaining = Math.max(
            0,
            Math.min(100, Math.round(100 - window.usedPercent)),
          )
          const reset =
            remaining === 0 && window.resetsAt
              ? ` · resets in ${formatResetCountdown({ resetsAt: window.resetsAt, now })}`
              : ''
          return `${period} ${remaining}% left${reset}`
        })
        .join(' · ') || 'Usage unavailable',
  }
}
