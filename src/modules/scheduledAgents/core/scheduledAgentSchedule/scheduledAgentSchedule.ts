import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import {
  scheduledAgentIdSchema,
  scheduledAgentScheduleSchema,
  type ScheduledAgentSchedule,
  type ScheduledAgentStateFile,
} from '../../../../schemas/scheduledAgent.schema'
import { CATCH_UP_MS } from '../../../jobs/core/jobSchedules/jobSchedules'
import {
  cronProblem,
  nextCronRun,
  previousCronRun,
} from '../../../jobs/core/nextCronRun/nextCronRun'
import {
  resolveScheduledAgentsDirectory,
  scheduledAgentFolder,
} from '../scheduledAgentPaths/scheduledAgentPaths'

export type ScheduleRead =
  | { found: false }
  | { found: true; problem: string }
  | { found: true; schedule: ScheduledAgentSchedule; writtenAt: string }

/** The `schedule.json` a Scheduled agent wrote, or why it can't run. */
export async function readScheduledAgentSchedule(props: {
  root: string
  id: string
}): Promise<ScheduleRead> {
  const file = join((await scheduledAgentFolder(props)).folder, 'schedule.json')
  const text = await readFile(file, 'utf8').catch(() => null)
  if (text === null) return { found: false }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { found: true, problem: 'schedule.json is not valid JSON.' }
  }
  const parsed = scheduledAgentScheduleSchema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return {
      found: true,
      problem: `schedule.json ${issue?.path.join('.') || ''}: ${issue?.message ?? 'is invalid'}.`,
    }
  }
  const { problem } = cronProblem({ cron: parsed.data.cron })
  if (problem) return { found: true, problem: `schedule.json cron: ${problem}` }
  const { mtime } = await stat(file)
  return { found: true, schedule: parsed.data, writtenAt: mtime.toISOString() }
}

/** The names of the folders in the project's tracked Scheduled agents folder, sorted. */
export async function listScheduledAgentIds(props: {
  root: string
}): Promise<{ ids: string[] }> {
  const parent = (await resolveScheduledAgentsDirectory(props)).absolute
  const entries = await readdir(parent, { withFileTypes: true }).catch(() => [])
  const ids = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => scheduledAgentIdSchema.safeParse(name).success)
    .sort()
  return { ids }
}

/** Every Scheduled agent in the project's tracked folder with a schedule that runs. */
export async function listScheduledAgentSchedules(props: { root: string }): Promise<{
  agents: { id: string; schedule: ScheduledAgentSchedule; writtenAt: string }[]
}> {
  const { ids } = await listScheduledAgentIds(props)
  const reads = await Promise.all(
    ids.map(async (id) => ({
      id,
      read: await readScheduledAgentSchedule({ root: props.root, id }),
    })),
  )
  return {
    agents: reads.flatMap(({ id, read }) =>
      read.found && 'schedule' in read
        ? [{ id, schedule: read.schedule, writtenAt: read.writtenAt }]
        : [],
    ),
  }
}

/** A schedule counts from its last run, and never from before it was written or resumed. */
function countsFrom(props: {
  id: string
  writtenAt: string
  state: ScheduledAgentStateFile
}): { after: Date } {
  const record = props.state.agents[props.id]
  const candidates = [props.writtenAt, record?.countsFrom, record?.lastRunAt]
    .filter((value): value is string => Boolean(value))
    .map((value) => new Date(value).getTime())
  return { after: new Date(Math.max(...candidates)) }
}

export type ScheduledAgentStep = { kind: 'fire' | 'skip'; id: string; dueAt: string }

/**
 * What the scheduler does now for one Scheduled agent: a run due within the
 * catch-up window fires once, an older one is skipped. Pure: the caller
 * applies it under the state lock.
 */
export function planScheduledAgent(props: {
  id: string
  schedule: ScheduledAgentSchedule
  writtenAt: string
  state: ScheduledAgentStateFile
  now: Date
}): { step: ScheduledAgentStep | null } {
  if (props.schedule.paused) return { step: null }
  const { after } = countsFrom(props)
  const { at: first } = nextCronRun({ cron: props.schedule.cron, after })
  if (!first || first.getTime() > props.now.getTime()) return { step: null }
  const { at: latest } = previousCronRun({
    cron: props.schedule.cron,
    atOrBefore: props.now,
  })
  const due = latest && latest.getTime() >= first.getTime() ? latest : first
  const kind = props.now.getTime() - due.getTime() > CATCH_UP_MS ? 'skip' : 'fire'
  return { step: { kind, id: props.id, dueAt: due.toISOString() } }
}

/** When a Scheduled agent runs next, or null while it is paused. */
export function nextScheduledAgentRun(props: {
  id: string
  schedule: ScheduledAgentSchedule
  writtenAt: string
  state: ScheduledAgentStateFile
  now: Date
}): { at: Date | null } {
  if (props.schedule.paused) return { at: null }
  const { after } = countsFrom(props)
  return nextCronRun({
    cron: props.schedule.cron,
    after: after > props.now ? after : props.now,
  })
}
