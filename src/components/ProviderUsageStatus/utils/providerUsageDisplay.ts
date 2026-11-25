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

const WEEK_MINUTES = 10080

export type EffectiveUsageWindow = {
  minutes: number
  /** Whole percent left, 0–100, after the weekly limit is applied. */
  remaining: number
  resetsAt: number | null
  /** The weekly limit is used up, so this shorter window can't be used either. */
  blockedByWeekly: boolean
}

const percentLeft = (usedPercent: number): number =>
  Math.max(0, Math.min(100, Math.round(100 - usedPercent)))

/**
 * Usage windows as they actually limit work. When the weekly window is used up
 * nothing can run, so every shorter window reads 0% left until the weekly reset.
 */
export function effectiveUsageWindows(props: {
  windows: { minutes: number; usedPercent: number; resetsAt: number | null }[]
}): { windows: EffectiveUsageWindow[]; weeklyExhausted: EffectiveUsageWindow | null } {
  const weekly = props.windows.find((window) => window.minutes === WEEK_MINUTES)
  const weeklyExhausted = weekly !== undefined && percentLeft(weekly.usedPercent) === 0
  const windows = props.windows.map((window) => {
    const blockedByWeekly =
      weeklyExhausted &&
      window.minutes !== WEEK_MINUTES &&
      percentLeft(window.usedPercent) > 0
    return {
      minutes: window.minutes,
      remaining: blockedByWeekly ? 0 : percentLeft(window.usedPercent),
      resetsAt: blockedByWeekly ? (weekly?.resetsAt ?? null) : window.resetsAt,
      blockedByWeekly,
    }
  })
  return {
    windows,
    weeklyExhausted: weeklyExhausted
      ? (windows.find((window) => window.minutes === WEEK_MINUTES) ?? null)
      : null,
  }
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
  const reset = (resetsAt: number | null): string =>
    resetsAt ? ` · resets in ${formatResetCountdown({ resetsAt, now })}` : ''
  const effective = effectiveUsageWindows({ windows: props.usage.windows })
  // An exhausted weekly limit is the whole story: nothing runs until it resets.
  if (effective.weeklyExhausted)
    return { text: `0% left${reset(effective.weeklyExhausted.resetsAt)}` }
  return {
    text:
      effective.windows
        .filter((window) => window.minutes !== WEEK_MINUTES)
        .map((window) => {
          const period =
            window.minutes % 60 === 0
              ? `${window.minutes / 60}-hour`
              : `${window.minutes}-minute`
          return `${period} ${window.remaining}% left${window.remaining === 0 ? reset(window.resetsAt) : ''}`
        })
        .join(' · ') || 'Usage unavailable',
  }
}
