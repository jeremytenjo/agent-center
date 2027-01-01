import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { contentIdSchema } from '../../../../../schemas/content.schema'
import { projectDataDirectory } from '../../../../../core/storage/projectDataDirectory/projectDataDirectory'

/**
 * How late a scheduled portfolio publish may still start, matching the
 * execution window of other scheduled posts. Older ones are marked missed.
 */
export const PORTFOLIO_RUN_WINDOW_MS = 15 * 60_000

/**
 * How late a publish that waited for the publishing lock may still start.
 * Waiting is recorded on the item, so Agent Center being closed still counts
 * as missed after the normal window.
 */
export const PORTFOLIO_QUEUE_WINDOW_MS = 6 * 60 * 60_000

const timestamp = z.iso.datetime({ offset: true })
const portfolioScheduleItem = z.strictObject({
  id: z.uuid(),
  contentId: contentIdSchema,
  /** Destination id (defaults to `portfolio` for older schedule entries). */
  destination: z.string().max(100).optional(),
  accountId: z.uuid(),
  scheduledAt: timestamp,
  timeZone: z.string().max(100).optional(),
  authorizedAt: timestamp,
  status: z.enum(['scheduled', 'started', 'failed', 'cancelled']),
  conversationId: z.string().max(200).optional(),
  startedAt: timestamp.optional(),
  /** When it first waited for another publish to finish. */
  waitingSince: timestamp.optional(),
  error: z.string().max(2000).optional(),
})
const portfolioScheduleFile = z.strictObject({
  schemaVersion: z.literal(1),
  items: z.array(portfolioScheduleItem).max(500),
})
export type PortfolioScheduleItem = z.output<typeof portfolioScheduleItem>

/** Whether a due publish is past the window in which it may still start. */
export function isLatePortfolioPublish(props: {
  item: Pick<PortfolioScheduleItem, 'scheduledAt' | 'waitingSince'>
  now: number
}): boolean {
  return (
    props.now - Date.parse(props.item.scheduledAt) >
    (props.item.waitingSince ? PORTFOLIO_QUEUE_WINDOW_MS : PORTFOLIO_RUN_WINDOW_MS)
  )
}

/**
 * Portfolio publishes the person authorized for a later time. The portfolio
 * is written by the post's Content Agent, not a publishing API, so these live
 * in the project's local app data instead of the publishing queue; the post's
 * committed `schedule` is what every Mac sees. Only
 * desktop-confirmed or automatically scheduled batches add to it; the
 * scheduler starts each one.
 */
export const portfolioSchedulePath = (props: { repositoryRoot: string }) =>
  join(projectDataDirectory({ root: props.repositoryRoot }), 'portfolio-schedule.json')

export async function readPortfolioSchedule(props: {
  repositoryRoot: string
}): Promise<{ items: PortfolioScheduleItem[] }> {
  const text = await readFile(portfolioSchedulePath(props), 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined
      throw error
    },
  )
  if (text === undefined) return { items: [] }
  const parsed = portfolioScheduleFile.safeParse(JSON.parse(text))
  if (!parsed.success) throw new Error('The portfolio schedule file is invalid.')
  return { items: parsed.data.items }
}

const writes = new Map<string, Promise<unknown>>()

/** Serializes changes per checkout and writes the file atomically. */
async function mutatePortfolioSchedule<T>(props: {
  repositoryRoot: string
  change: (items: PortfolioScheduleItem[]) => {
    items: PortfolioScheduleItem[]
    result: T
  }
}): Promise<T> {
  const file = portfolioSchedulePath(props)
  const previous = writes.get(file) ?? Promise.resolve()
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const { items } = await readPortfolioSchedule(props)
      const changed = props.change(items)
      // Settled entries older than 30 days are history nobody reads.
      const cutoff = Date.now() - 30 * 86_400_000
      const kept = changed.items.filter(
        (item) => item.status === 'scheduled' || Date.parse(item.scheduledAt) > cutoff,
      )
      await mkdir(dirname(file), { recursive: true })
      const temporary = file + '.' + process.pid + '.' + randomUUID() + '.tmp'
      await writeFile(
        temporary,
        JSON.stringify({ schemaVersion: 1, items: kept }, null, 2) + '\n',
      )
      await rename(temporary, file)
      return changed.result
    })
  writes.set(file, next)
  return next
}

/** Adds authorized agent publishes, replacing a post's earlier pending one for the same destination. */
export function schedulePortfolioPublishes(props: {
  repositoryRoot: string
  items: Pick<
    PortfolioScheduleItem,
    'contentId' | 'destination' | 'accountId' | 'scheduledAt' | 'timeZone'
  >[]
  now?: Date
}) {
  const authorizedAt = (props.now ?? new Date()).toISOString()
  const keyOf = (item: { contentId: string; destination?: string }) =>
    item.contentId + '\n' + (item.destination ?? 'portfolio')
  return mutatePortfolioSchedule({
    repositoryRoot: props.repositoryRoot,
    change: (items) => {
      const replaced = new Set(props.items.map(keyOf))
      const added = props.items.map((item): PortfolioScheduleItem => ({
        id: randomUUID(),
        contentId: item.contentId,
        ...(item.destination ? { destination: item.destination } : {}),
        accountId: item.accountId,
        scheduledAt: new Date(item.scheduledAt).toISOString(),
        ...(item.timeZone ? { timeZone: item.timeZone } : {}),
        authorizedAt,
        status: 'scheduled',
      }))
      return {
        items: [
          ...items.map((item) =>
            item.status === 'scheduled' && replaced.has(keyOf(item))
              ? {
                  ...item,
                  status: 'cancelled' as const,
                  error: 'Replaced by a new schedule.',
                }
              : item,
          ),
          ...added,
        ],
        result: { scheduled: added },
      }
    },
  })
}

export function cancelPortfolioPublish(props: { repositoryRoot: string; id: string }) {
  return mutatePortfolioSchedule({
    repositoryRoot: props.repositoryRoot,
    change: (items) => {
      const found = items.find((item) => item.id === props.id)
      if (!found || found.status !== 'scheduled')
        throw new Error('That portfolio publish is no longer scheduled.')
      return {
        items: items.map((item) =>
          item.id === props.id ? { ...item, status: 'cancelled' as const } : item,
        ),
        result: { cancelled: found },
      }
    },
  })
}

/**
 * Claims the publishes that are due: each is marked started before its agent
 * turn begins, so a second caller never starts it twice. Only one post starts
 * at a time, the earliest due; the rest wait. With `hold`, another publish
 * holds the publishing lock and every due publish waits. A waiting publish may
 * start up to the queue window late; any other one later than the run window
 * is marked missed instead.
 */
export function claimDuePortfolioPublishes(props: {
  repositoryRoot: string
  now?: Date
  hold?: boolean
  /** When set, skips items matching these destinations (e.g. already handled by direct batch). */
  excludeDestinations?: string[]
}) {
  const now = (props.now ?? new Date()).getTime()
  const stamp = new Date(now).toISOString()
  const excluded = new Set(props.excludeDestinations ?? [])
  const destinationOf = (item: PortfolioScheduleItem) => item.destination ?? 'portfolio'
  return mutatePortfolioSchedule({
    repositoryRoot: props.repositoryRoot,
    change: (items) => {
      const late = (item: PortfolioScheduleItem) => isLatePortfolioPublish({ item, now })
      const due = items.filter(
        (item) =>
          item.status === 'scheduled' &&
          !excluded.has(destinationOf(item)) &&
          Date.parse(item.scheduledAt) <= now &&
          !late(item),
      )
      const first = props.hold
        ? undefined
        : [...due].sort(
            (left, right) =>
              Date.parse(left.scheduledAt) - Date.parse(right.scheduledAt) ||
              left.contentId.localeCompare(right.contentId),
          )[0]
      const claimed: PortfolioScheduleItem[] = []
      const next = items.map((item): PortfolioScheduleItem => {
        const at = Date.parse(item.scheduledAt)
        if (item.status !== 'scheduled' || at > now || excluded.has(destinationOf(item)))
          return item
        if (late(item))
          return {
            ...item,
            status: 'failed',
            error: item.waitingSince
              ? 'It waited too long for other publishes to finish. Schedule it again.'
              : 'Agent Center was not running at the scheduled time. Schedule it again.',
          }
        if (first && item.contentId === first.contentId) {
          const started = { ...item, status: 'started' as const, startedAt: stamp }
          claimed.push(started)
          return started
        }
        return item.waitingSince ? item : { ...item, waitingSince: stamp }
      })
      return { items: next, result: { claimed } }
    },
  })
}

/**
 * Claims ALL due portfolio items at once so a direct-publishing portfolio repo
 * can write, validate, commit, and push every due post in a single batch.
 */
export function claimDueDirectPortfolioPublishes(props: {
  repositoryRoot: string
  now?: Date
  hold?: boolean
}) {
  const now = (props.now ?? new Date()).getTime()
  const stamp = new Date(now).toISOString()
  return mutatePortfolioSchedule({
    repositoryRoot: props.repositoryRoot,
    change: (items) => {
      const late = (item: PortfolioScheduleItem) => isLatePortfolioPublish({ item, now })
      const claimed: PortfolioScheduleItem[] = []
      const next = items.map((item): PortfolioScheduleItem => {
        const destination = item.destination ?? 'portfolio'
        if (destination !== 'portfolio') return item
        const at = Date.parse(item.scheduledAt)
        if (item.status !== 'scheduled' || at > now) return item
        if (late(item))
          return {
            ...item,
            status: 'failed',
            error: item.waitingSince
              ? 'It waited too long for other publishes to finish. Schedule it again.'
              : 'Agent Center was not running at the scheduled time. Schedule it again.',
          }
        if (props.hold) return item.waitingSince ? item : { ...item, waitingSince: stamp }
        const started = { ...item, status: 'started' as const, startedAt: stamp }
        claimed.push(started)
        return started
      })
      return { items: next, result: { claimed } }
    },
  })
}

/** Records the agent conversation a publish started in, or why it could not start. */
export function recordPortfolioRun(props: {
  repositoryRoot: string
  id: string
  conversationId?: string
  status?: 'failed' | 'cancelled'
  error?: string
}) {
  const nextStatus = props.status ?? (props.error ? 'failed' : undefined)
  return mutatePortfolioSchedule({
    repositoryRoot: props.repositoryRoot,
    change: (items) => ({
      items: items.map((item) =>
        item.id !== props.id
          ? item
          : {
              ...item,
              ...(props.conversationId ? { conversationId: props.conversationId } : {}),
              ...(nextStatus ? { status: nextStatus } : {}),
              ...(props.error ? { error: props.error.slice(0, 2000) } : {}),
            },
      ),
      result: undefined,
    }),
  })
}

/** The checkout's git root for a registered project folder, which may be nested. */
export function repositoryRootOf(directory: string): string | undefined {
  let current = directory
  for (;;) {
    if (existsSync(join(current, '.git'))) return current
    const parent = dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}

/**
 * Whether any registered project has a portfolio publish due, and the next
 * one ahead. Reads only the schedule files, so it never starts a server.
 */
export async function peekPortfolioSchedules(props: {
  directories: string[]
  now?: Date
}): Promise<{ projects: { directory: string; due: boolean; nextAt?: string }[] }> {
  const now = (props.now ?? new Date()).getTime()
  // One server per checkout fires its publishes, so a nested project never
  // starts the same publish as its repository's root project.
  const checkouts = new Map<string, string>()
  for (const directory of props.directories) {
    const repositoryRoot = repositoryRootOf(directory)
    if (!repositoryRoot) continue
    const known = checkouts.get(repositoryRoot)
    if (!known || directory === repositoryRoot) checkouts.set(repositoryRoot, directory)
  }
  const projects = await Promise.all(
    [...checkouts].map(async ([repositoryRoot, directory]) => {
      const { items } = await readPortfolioSchedule({ repositoryRoot }).catch(() => ({
        items: [] as PortfolioScheduleItem[],
      }))
      const pending = items.filter((item) => item.status === 'scheduled')
      if (!pending.length) return undefined
      const due = pending.some((item) => Date.parse(item.scheduledAt) <= now)
      const nextAt = pending
        .map((item) => item.scheduledAt)
        .filter((at) => Date.parse(at) > now)
        .sort((a, b) => Date.parse(a) - Date.parse(b))[0]
      return { directory, due, ...(nextAt ? { nextAt } : {}) }
    }),
  )
  return { projects: projects.filter((item) => item !== undefined) }
}
