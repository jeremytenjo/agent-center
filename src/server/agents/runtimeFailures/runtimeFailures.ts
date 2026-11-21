const usageLimitPattern =
  /usage limit|rate limit|quota|out of credits|insufficient_quota/i

const clockTimePattern = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?$/i

/** Parse the reset text Codex prints, which is usually a local clock time. */
function parseResetTime(reset: string, now: Date): Date | undefined {
  const clock = reset.trim().match(clockTimePattern)
  if (clock) {
    const hours = (Number(clock[1]) % 12) + (clock[4]?.toLowerCase() === 'pm' ? 12 : 0)
    const minutes = Number(clock[2])
    const seconds = Number(clock[3] ?? 0)
    if (hours > 23 || minutes > 59 || seconds > 59) return undefined
    const candidate = new Date(now)
    candidate.setHours(hours, minutes, seconds, 0)
    if (candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1)
    return candidate
  }
  const absolute = new Date(reset.trim())
  if (!Number.isNaN(absolute.getTime()) && absolute.getTime() > now.getTime())
    return absolute
  return undefined
}

/** A short "in 42 minutes" for a future instant, or undefined once it passed. */
export function formatTimeUntil(target: Date, now: Date): string | undefined {
  const seconds = Math.round((target.getTime() - now.getTime()) / 1000)
  if (seconds <= 0) return undefined
  if (seconds < 60) return 'in less than a minute'
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? '' : 's'}`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return `in ${hours} hour${hours === 1 ? '' : 's'}${rest ? ` ${rest} minute${rest === 1 ? '' : 's'}` : ''}`
}

/**
 * Turn a Codex runtime failure into a chat message. A usage limit is not a bug,
 * so it reads as an actionable notice with the reset time and the time left
 * instead of the raw provider string, which repeats an upgrade URL.
 */
export function describeCodexTurnFailure(props: {
  message?: string
  status?: string
  now?: Date
}): string {
  const message = props.message?.trim() ?? ''
  if (usageLimitPattern.test(message)) {
    const reset = message.match(/try again at ([^.)]+)/i)?.[1]?.trim()
    const now = props.now ?? new Date()
    const remaining = reset ? parseResetTime(reset, now) : undefined
    const until = remaining ? formatTimeUntil(remaining, now) : undefined
    return `Codex usage limit reached.${reset ? ` The limit resets at ${reset}${until ? ` (${until})` : ''}.` : ''} Upgrade your plan or wait for the reset, then send the message again.`
  }
  return message || `Codex turn ${props.status ?? 'failed'}.`
}
