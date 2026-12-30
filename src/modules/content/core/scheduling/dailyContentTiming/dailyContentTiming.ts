import type { ContentScheduling } from '../../../../../schemas/contentScheduling.schema'

const days = new Map<string, Map<string, string>>()

export function localContentDay(props: { now: Date; timeZone: string }) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: props.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return { day: formatter.format(props.now) }
}

/** First occurrence in a repeated DST hour; nonexistent wall-clock minutes are skipped. */
export function contentDayTimes(props: { day: string; timeZone: string }) {
  const key = `${props.day}/${props.timeZone}`
  const cached = days.get(key)
  if (cached) return { times: cached }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: props.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const times = new Map<string, string>()
  const start = Date.parse(`${props.day}T00:00:00Z`) - 14 * 3_600_000
  Array.from({ length: 52 * 60 }).forEach((_, minute) => {
    const at = new Date(start + minute * 60_000)
    const parts = Object.fromEntries(
      formatter.formatToParts(at).map((part) => [part.type, part.value]),
    )
    if (`${parts.year}-${parts.month}-${parts.day}` !== props.day) return
    const time = `${parts.hour}:${parts.minute}`
    if (!times.has(time)) times.set(time, at.toISOString())
  })
  if (days.size >= 32) days.clear()
  days.set(key, times)
  return { times }
}

function addDays(props: { day: string; days: number }) {
  return new Date(Date.parse(`${props.day}T12:00:00Z`) + props.days * 86_400_000)
    .toISOString()
    .slice(0, 10)
}

/**
 * A posting time after the generation time is published the same day; one at or
 * before it (drafts at 21:00, posts at 09:00) is published the next day.
 */
export function postingTargets(props: { settings: ContentScheduling; day: string }) {
  const nextDay = addDays({ day: props.day, days: 1 })
  return {
    targets: props.settings.postingTimes.map((time) => {
      const day = time > props.settings.generationTime ? props.day : nextDay
      return {
        day,
        at: contentDayTimes({ day, timeZone: props.settings.timeZone }).times.get(time),
      }
    }),
  }
}

export function dailyContentTiming(props: {
  settings: ContentScheduling
  now: Date
  lastDay?: string
}) {
  const { day } = localContentDay({ now: props.now, timeZone: props.settings.timeZone })
  const { times } = contentDayTimes({ day, timeZone: props.settings.timeZone })
  const generationAt = times.get(props.settings.generationTime)
  const due =
    props.settings.enabled &&
    props.lastDay !== day &&
    Boolean(generationAt && Date.parse(generationAt) <= props.now.getTime())
  const { targets } = postingTargets({ settings: props.settings, day })
  /** Posting times per publication day, so a run fills each day only up to its count. */
  const perDay: Record<string, number> = {}
  targets.forEach((target) => {
    perDay[target.day] = (perDay[target.day] ?? 0) + 1
  })
  const slots = targets
    .flatMap((target) =>
      target.at && Date.parse(target.at) > props.now.getTime() ? [target.at] : [],
    )
    .sort()
  let nextAt: string | null = null
  if (props.settings.enabled) {
    Array.from({ length: 3 }).some((_, offset) => {
      const candidateDay = addDays({ day, days: offset })
      const at = contentDayTimes({
        day: candidateDay,
        timeZone: props.settings.timeZone,
      }).times.get(props.settings.generationTime)
      if (candidateDay !== props.lastDay && at && Date.parse(at) > props.now.getTime()) {
        nextAt = at
        return true
      }
      return false
    })
  }
  return { day, due, slots, perDay, nextAt }
}
