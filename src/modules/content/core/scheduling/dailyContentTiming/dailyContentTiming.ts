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
 * The open posting slots from `now` on, in order: every future posting time of
 * each day, up to the day's post count minus the posts already planned that day
 * and never a time another post already takes. Drafts made at 21:00 therefore
 * start on the next day's slots, and a long batch spreads over the days after.
 */
export function openPostingSlots(props: {
  settings: ContentScheduling
  now: Date
  days: number
  plannedOn: (day: string) => number
  taken: (at: string) => boolean
}) {
  const { day: today } = localContentDay({
    now: props.now,
    timeZone: props.settings.timeZone,
  })
  const slots: string[] = []
  Array.from({ length: props.days }).forEach((_, offset) => {
    const day = addDays({ day: today, days: offset })
    const { times } = contentDayTimes({ day, timeZone: props.settings.timeZone })
    let free = props.settings.postingTimes.length - props.plannedOn(day)
    ;[...props.settings.postingTimes].sort().forEach((time) => {
      const at = times.get(time)
      if (free <= 0 || !at || Date.parse(at) <= props.now.getTime() || props.taken(at))
        return
      slots.push(at)
      free -= 1
    })
  })
  return { slots }
}

/**
 * How long after its generation time a night's run may still start. It covers
 * a run that waited in the nightly queue past midnight; it is not a backfill
 * of nights Agent Center missed.
 */
export const DAILY_RUN_GRACE_MS = 8 * 60 * 60_000

export function dailyContentTiming(props: {
  settings: ContentScheduling
  now: Date
  lastDay?: string
}) {
  const { day: today } = localContentDay({
    now: props.now,
    timeZone: props.settings.timeZone,
  })
  const generationOn = (day: string) =>
    contentDayTimes({ day, timeZone: props.settings.timeZone }).times.get(
      props.settings.generationTime,
    )
  const todayAt = generationOn(today)
  const yesterday = addDays({ day: today, days: -1 })
  const yesterdayAt = generationOn(yesterday)
  // Before today's generation time, yesterday's run is still due within the grace.
  const waiting =
    !(todayAt && Date.parse(todayAt) <= props.now.getTime()) &&
    props.lastDay !== yesterday &&
    Boolean(
      yesterdayAt &&
      Date.parse(yesterdayAt) <= props.now.getTime() &&
      props.now.getTime() - Date.parse(yesterdayAt) <= DAILY_RUN_GRACE_MS,
    )
  const day = waiting ? yesterday : today
  const generationAt = waiting ? yesterdayAt : todayAt
  const due =
    props.settings.enabled &&
    props.lastDay !== day &&
    Boolean(generationAt && Date.parse(generationAt) <= props.now.getTime())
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
  return { day, due, nextAt }
}
