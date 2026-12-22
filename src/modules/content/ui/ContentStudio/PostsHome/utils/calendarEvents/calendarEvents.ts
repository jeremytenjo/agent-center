import type { StudioList } from '../../../studioApi'

type Row = StudioList['entries'][number]

/** The publishing job fields the calendar reads. */
export type CalendarJob = {
  projectId: string
  contentId: string
  title?: string
  destination: string
  status: string
  scheduledAt?: string
  dueAt: number
}

export type CalendarEvent = {
  key: string
  kind: 'scheduled' | 'published'
  projectId: string
  id: string
  title: string
  /** The earliest time of this post's sends that day. */
  at: Date
  destinations: string[]
}

/**
 * Scheduled portfolio publishes as calendar jobs. They run through the post's
 * Content Agent instead of the publishing queue, but read the same way.
 */
export function portfolioCalendarJobs(props: {
  projectId: string
  items: { contentId: string; scheduledAt: string; status: string }[]
}): { jobs: CalendarJob[] } {
  return {
    jobs: props.items
      .filter((item) => item.status === 'scheduled')
      .map((item) => ({
        projectId: props.projectId,
        contentId: item.contentId,
        destination: 'portfolio',
        status: 'scheduled',
        scheduledAt: item.scheduledAt,
        dueAt: Date.parse(item.scheduledAt),
      })),
  }
}

/** Jobs that will still send: what the calendar shows as scheduled. */
const pendingJobs = ['scheduled', 'ready', 'preparing', 'publishing']

/** A local `YYYY-MM-DD` key for a date, so events group by the viewer's day. */
export function dayKey(props: { date: Date }) {
  const date = props.date
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

/**
 * Posts on the calendar: every destination a post was published to on its
 * publication time, and every send still ahead on its scheduled time. Sends of
 * one post on the same day and kind become one event listing the destinations.
 */
export function calendarEvents(props: { rows: Row[]; jobs: CalendarJob[] }) {
  const titles = new Map(
    props.rows.flatMap((row) =>
      row.id ? [[row.projectId + '\n' + row.id, row.title ?? row.id] as const] : [],
    ),
  )
  const sends: (Omit<CalendarEvent, 'key' | 'destinations'> & { destination: string })[] =
    []
  const add = (props: {
    kind: CalendarEvent['kind']
    projectId: string
    id: string
    title?: string | null
    at: string | number | undefined
    destination: string
  }) => {
    if (props.at === undefined) return
    const at = new Date(props.at)
    if (Number.isNaN(at.getTime())) return
    sends.push({
      kind: props.kind,
      projectId: props.projectId,
      id: props.id,
      title: titles.get(props.projectId + '\n' + props.id) ?? props.title ?? props.id,
      at,
      destination: props.destination,
    })
  }
  props.rows.forEach((row) => {
    if (!row.id) return
    row.publications.forEach((publication) => {
      if (publication.status === 'published')
        add({
          kind: 'published',
          projectId: row.projectId,
          id: row.id!,
          at: publication.publishedAt,
          destination: publication.destination,
        })
      // A destination that holds the post for a later time on its own side.
      if (publication.status === 'scheduled')
        add({
          kind: 'scheduled',
          projectId: row.projectId,
          id: row.id!,
          at: publication.scheduledAt,
          destination: publication.destination,
        })
    })
  })
  props.jobs.forEach((job) => {
    if (!pendingJobs.includes(job.status)) return
    add({
      kind: 'scheduled',
      projectId: job.projectId,
      id: job.contentId,
      title: job.title,
      at: job.scheduledAt ?? job.dueAt,
      destination: job.destination,
    })
  })
  const events = new Map<string, CalendarEvent>()
  sends
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .forEach((send) => {
      const key = [send.kind, send.projectId, send.id, dayKey({ date: send.at })].join(
        '\n',
      )
      const event = events.get(key)
      if (!event) {
        events.set(key, {
          key,
          kind: send.kind,
          projectId: send.projectId,
          id: send.id,
          title: send.title,
          at: send.at,
          destinations: [send.destination],
        })
      } else if (!event.destinations.includes(send.destination)) {
        event.destinations.push(send.destination)
      }
    })
  return { events: [...events.values()] }
}

/** A post's key in the map `postDates` returns. */
export function postDateKey(props: { projectId: string; id: string }) {
  return props.projectId + '\n' + props.id
}

/**
 * The one date the posts table shows for each post: the next scheduled send of
 * a scheduled post, otherwise the latest publication, falling back to whichever
 * kind the post has.
 */
export function postDates(props: {
  events: CalendarEvent[]
  statuses: Map<string, string | null>
}) {
  const byPost = new Map<string, CalendarEvent[]>()
  props.events.forEach((event) => {
    const key = postDateKey(event)
    byPost.set(key, [...(byPost.get(key) ?? []), event])
  })
  const dates = new Map<string, { kind: CalendarEvent['kind']; at: Date }>()
  byPost.forEach((events, key) => {
    const times = (kind: CalendarEvent['kind']) =>
      events
        .filter((event) => event.kind === kind)
        .map((event) => event.at)
        .sort((a, b) => a.getTime() - b.getTime())
    const scheduled = times('scheduled')[0]
    const published = times('published').at(-1)
    const preferScheduled = props.statuses.get(key) === 'scheduled'
    const date = preferScheduled
      ? scheduled
        ? { kind: 'scheduled' as const, at: scheduled }
        : published && { kind: 'published' as const, at: published }
      : published
        ? { kind: 'published' as const, at: published }
        : scheduled && { kind: 'scheduled' as const, at: scheduled }
    if (date) dates.set(key, date)
  })
  return { dates }
}

/** The weeks shown for a month: whole weeks from Sunday, covering every day of it. */
export function monthWeeks(props: { month: Date }) {
  const first = new Date(props.month.getFullYear(), props.month.getMonth(), 1)
  const start = new Date(first)
  start.setDate(1 - first.getDay())
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0)
  const weeks: Date[][] = []
  const day = new Date(start)
  while (day <= last || day.getDay() !== 0) {
    if (day.getDay() === 0) weeks.push([])
    weeks[weeks.length - 1]!.push(new Date(day))
    day.setDate(day.getDate() + 1)
  }
  return { weeks }
}
