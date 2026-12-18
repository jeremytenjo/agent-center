type Field = { min: number; max: number; names?: Record<string, number> }

const days: Record<string, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
}
const months: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}

const fields: Field[] = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12, names: months },
  { min: 0, max: 7, names: days },
]

const fieldNames = ['minute', 'hour', 'day of month', 'month', 'day of week']

export class CronError extends Error {}

function parseValue(props: { text: string; field: Field; name: string }): number {
  const named = props.field.names?.[props.text.toLowerCase()]
  const value = named ?? (/^\d+$/.test(props.text) ? Number(props.text) : Number.NaN)
  if (!Number.isInteger(value) || value < props.field.min || value > props.field.max)
    throw new CronError(`"${props.text}" is not a valid ${props.name}.`)
  return value
}

/** The values one cron field allows: `*`, lists, ranges and steps. */
function parseField(props: { text: string; field: Field; name: string }): {
  values: Set<number>
  any: boolean
} {
  const values = new Set<number>()
  props.text.split(',').forEach((part) => {
    const slashParts = part.split('/')
    if (slashParts.length > 2)
      throw new CronError(`"${part}" has too many "/" separators in the ${props.name}.`)
    const [range, stepText] = slashParts
    const step =
      stepText === undefined ? 1 : /^\d+$/.test(stepText) ? Number(stepText) : Number.NaN
    if (!Number.isInteger(step) || step < 1)
      throw new CronError(`"${part}" has an invalid step in the ${props.name}.`)
    let start = props.field.min
    let end = props.field.max
    if (range !== '*') {
      const dashParts = range.split('-')
      if (dashParts.length > 2)
        throw new CronError(`"${part}" has too many "-" separators in the ${props.name}.`)
      const [from, to] = dashParts
      start = parseValue({ text: from, field: props.field, name: props.name })
      end =
        to === undefined
          ? stepText === undefined
            ? start
            : props.field.max
          : parseValue({ text: to, field: props.field, name: props.name })
      if (end < start)
        throw new CronError(`"${part}" runs backwards in the ${props.name}.`)
    }
    Array.from({ length: Math.floor((end - start) / step) + 1 }, (_, index) =>
      values.add(start + index * step),
    )
  })
  return { values, any: props.text === '*' }
}

export type CronSchedule = {
  minutes: Set<number>
  hours: Set<number>
  daysOfMonth: Set<number>
  months: Set<number>
  daysOfWeek: Set<number>
  anyDayOfMonth: boolean
  anyDayOfWeek: boolean
}

/** Parses a five-field cron expression (minute hour day-of-month month day-of-week). */
export function parseCron(props: { cron: string }): { schedule: CronSchedule } {
  const parts = props.cron.trim().split(/\s+/)
  if (parts.length !== 5)
    throw new CronError(
      'Use five fields: minute hour day-of-month month day-of-week, such as "0 9 * * 1-5".',
    )
  const parsed = parts.map((text, index) =>
    parseField({ text, field: fields[index], name: fieldNames[index] }),
  )
  const daysOfWeek = new Set([...parsed[4].values].map((day) => day % 7))
  return {
    schedule: {
      minutes: parsed[0].values,
      hours: parsed[1].values,
      daysOfMonth: parsed[2].values,
      months: parsed[3].values,
      daysOfWeek,
      anyDayOfMonth: parsed[2].any,
      anyDayOfWeek: parsed[4].any,
    },
  }
}

/** Cron's day rule: when both day fields are restricted, either may match. */
function dayMatches(props: { schedule: CronSchedule; date: Date }): boolean {
  const { schedule, date } = props
  const monthDay = schedule.daysOfMonth.has(date.getDate())
  const weekDay = schedule.daysOfWeek.has(date.getDay())
  if (schedule.anyDayOfMonth && schedule.anyDayOfWeek) return true
  if (schedule.anyDayOfMonth) return weekDay
  if (schedule.anyDayOfWeek) return monthDay
  return monthDay || weekDay
}

/** How far ahead to look before giving up on an expression that never matches. */
const SEARCH_DAYS = 366 * 4

/**
 * The first time strictly after `after` that the cron expression matches, in
 * the machine's local time zone, or null when it never does.
 */
export function nextCronRun(props: { cron: string; after: Date }): { at: Date | null } {
  const { schedule } = parseCron({ cron: props.cron })
  const start = new Date(props.after.getTime())
  start.setSeconds(0, 0)
  start.setMinutes(start.getMinutes() + 1)
  const times = [...schedule.hours]
    .sort((a, b) => a - b)
    .flatMap((hour) =>
      [...schedule.minutes].sort((a, b) => a - b).map((minute) => ({ hour, minute })),
    )
  const timeOn = (day: Date): Date | undefined =>
    times
      .map(
        ({ hour, minute }) =>
          new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute),
      )
      // A daylight-saving gap moves the hour; skip times that don't exist.
      .filter((candidate, index) => candidate.getHours() === times[index].hour)
      .find((candidate) => candidate.getTime() >= start.getTime())
  let found: Date | undefined
  Array.from({ length: SEARCH_DAYS }).some((_, offset) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset)
    if (!schedule.months.has(day.getMonth() + 1)) return false
    if (!dayMatches({ schedule, date: day })) return false
    found = timeOn(day)
    return Boolean(found)
  })
  return { at: found ?? null }
}

/**
 * The latest time at or before `atOrBefore` that the cron expression matches,
 * in the machine's local time zone, or null when it never does.
 */
export function previousCronRun(props: { cron: string; atOrBefore: Date }): {
  at: Date | null
} {
  const { schedule } = parseCron({ cron: props.cron })
  const end = new Date(props.atOrBefore.getTime())
  end.setSeconds(0, 0)
  const times = [...schedule.hours]
    .sort((a, b) => b - a)
    .flatMap((hour) =>
      [...schedule.minutes].sort((a, b) => b - a).map((minute) => ({ hour, minute })),
    )
  const timeOn = (day: Date): Date | undefined =>
    times
      .map(
        ({ hour, minute }) =>
          new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute),
      )
      // A daylight-saving gap moves the hour; skip times that don't exist.
      .filter((candidate, index) => candidate.getHours() === times[index].hour)
      .find((candidate) => candidate.getTime() <= end.getTime())
  let found: Date | undefined
  Array.from({ length: SEARCH_DAYS }).some((_, offset) => {
    const day = new Date(end.getFullYear(), end.getMonth(), end.getDate() - offset)
    if (!schedule.months.has(day.getMonth() + 1)) return false
    if (!dayMatches({ schedule, date: day })) return false
    found = timeOn(day)
    return Boolean(found)
  })
  return { at: found ?? null }
}

/** Why a cron expression is invalid, or null when it is valid. */
export function cronProblem(props: { cron: string }): { problem: string | null } {
  try {
    parseCron(props)
    return { problem: null }
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) }
  }
}
