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
  const slots = props.settings.postingTimes
    .flatMap((time) => {
      const at = times.get(time)
      return at && Date.parse(at) > props.now.getTime() ? [at] : []
    })
    .sort()
  let nextAt: string | null = null
  if (props.settings.enabled) {
    Array.from({ length: 3 }).some((_, offset) => {
      const candidateDay = new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000)
        .toISOString()
        .slice(0, 10)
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
  return { day, due, slots, nextAt }
}
