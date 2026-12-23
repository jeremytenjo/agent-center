import type { ProviderUsage } from '../../../../../core/agents/providerUsage/providerUsage'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../../../../schemas/agentModel.schema'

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

export function usageWindowLabel(props: { minutes: number }): { label: string } {
  if (props.minutes === WEEK_MINUTES) return { label: 'Weekly' }
  if (props.minutes % 60 === 0) return { label: `${props.minutes / 60}-hour` }
  return { label: `${props.minutes}-minute` }
}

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

/**
 * Windows worth showing. Once the weekly limit is used up it is the whole story,
 * so the shorter windows it blocks are hidden instead of repeating a redundant
 * 0% left next to the weekly reset.
 */
export function visibleUsageWindows(props: {
  windows: EffectiveUsageWindow[]
  weeklyExhausted: EffectiveUsageWindow | null
}): { windows: EffectiveUsageWindow[] } {
  return { windows: props.weeklyExhausted ? [props.weeklyExhausted] : props.windows }
}

/**
 * One window in the compact title bar form: every visible window is listed so
 * the title bar and the provider settings card always report the same numbers.
 * The reset countdown appears only for a window that has no use left.
 */
export function formatUsageWindowSummary(props: {
  window: EffectiveUsageWindow
  now: number
}): { text: string } {
  const { label } = usageWindowLabel({ minutes: props.window.minutes })
  const reset =
    props.window.remaining === 0 &&
    !props.window.blockedByWeekly &&
    props.window.resetsAt !== null
      ? ` · resets in ${formatResetCountdown({ resetsAt: props.window.resetsAt, now: props.now })}`
      : ''
  return { text: `${label} ${props.window.remaining}% left${reset}` }
}

/** One window with its reset time, for the settings card and the title tooltip. */
export function formatUsageWindow(props: { window: EffectiveUsageWindow; now: number }): {
  text: string
} {
  const { label } = usageWindowLabel({ minutes: props.window.minutes })
  const reset =
    props.window.resetsAt !== null
      ? ` · resets in ${formatResetCountdown({ resetsAt: props.window.resetsAt, now: props.now })}`
      : ''
  const blocked = props.window.blockedByWeekly ? ' · weekly limit reached' : ''
  return { text: `${label} ${props.window.remaining}% left${reset}${blocked}` }
}

export function formatProviderUsage(props: { usage: ProviderUsage; now?: number }): {
  text: string
  detail: string
} {
  if (props.usage.kind === 'balance') {
    const text = props.usage.balances
      .map((balance) => `${balance.total} ${balance.currency} left`)
      .join(' · ')
    return { text, detail: text }
  }
  const now = props.now ?? Date.now()
  const effective = effectiveUsageWindows({ windows: props.usage.windows })
  const windows = visibleUsageWindows(effective).windows
  // The compact label stays short: the weekly window only appears once it is
  // the limit blocking work, unless it is the only window the provider reports.
  const shorterWindows = windows.filter((window) => window.minutes !== WEEK_MINUTES)
  const summaryWindows = effective.weeklyExhausted
    ? windows
    : shorterWindows.length
      ? shorterWindows
      : windows
  return {
    text:
      summaryWindows
        .map((window) => formatUsageWindowSummary({ window, now }).text)
        .join(' · ') || 'Usage unavailable',
    detail:
      windows.map((window) => formatUsageWindow({ window, now }).text).join(' · ') ||
      'Usage unavailable',
  }
}
