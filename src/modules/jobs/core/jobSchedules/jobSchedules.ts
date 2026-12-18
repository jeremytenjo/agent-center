import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  jobSchedulesFileSchema,
  type JobSchedule,
  type JobStateFile,
} from '../../../../schemas/job.schema'
import { jobWorkFolder } from '../jobPaths/jobPaths'
import { scheduleKey } from '../jobState/jobState'
import { cronProblem, nextCronRun, previousCronRun } from '../nextCronRun/nextCronRun'

/** The first message of a run when the schedule names none. */
export const DEFAULT_RUN_MESSAGE = 'Read TASK.md in this folder and do it.'

/** A run that came due more than this long ago is skipped, not caught up. */
export const CATCH_UP_MS = 12 * 60 * 60_000

/**
 * The schedules Personal Assistant declared in the job's work folder. A
 * missing file means setup hasn't made one yet; an invalid one is a problem
 * the job's card shows.
 */
export async function readJobSchedules(props: {
  root: string
  id: string
}): Promise<{ schedules: JobSchedule[]; found: boolean; problem?: string }> {
  const file = join(jobWorkFolder(props).folder, 'schedules.json')
  const text = await readFile(file, 'utf8').catch(() => null)
  if (text === null) return { schedules: [], found: false }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { schedules: [], found: true, problem: 'schedules.json is not valid JSON.' }
  }
  const parsed = jobSchedulesFileSchema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return {
      schedules: [],
      found: true,
      problem: `schedules.json ${issue?.path.join('.') || ''}: ${issue?.message ?? 'is invalid'}.`,
    }
  }
  const invalid = parsed.data.schedules
    .map((schedule) => ({
      schedule,
      problem: cronProblem({ cron: schedule.cron }).problem,
    }))
    .find((item) => item.problem)
  if (invalid)
    return {
      schedules: [],
      found: true,
      problem: `Schedule ${invalid.schedule.id}: ${invalid.problem}`,
    }
  return { schedules: parsed.data.schedules, found: true }
}

export type JobScheduleStep =
  | { kind: 'fire'; jobId: string; schedule: JobSchedule; dueAt: string }
  | { kind: 'skip'; jobId: string; schedule: JobSchedule; dueAt: string }

/** A schedule counts from its last run, and never from before the job was switched on. */
function countsFrom(props: {
  jobId: string
  schedule: JobSchedule
  state: JobStateFile
}): { after: Date | null } {
  const install = props.state.jobs[props.jobId]
  if (!install) return { after: null }
  const last =
    props.state.schedules[
      scheduleKey({ jobId: props.jobId, scheduleId: props.schedule.id }).key
    ]?.lastRunAt
  const onSince = new Date(install.onSince)
  return { after: last && new Date(last) > onSince ? new Date(last) : onSince }
}

/**
 * What the scheduler does now for one job's schedules: a run due within the
 * catch-up window fires once, an older one is skipped. Pure: the caller
 * applies the steps under the state lock.
 */
export function planJobSchedules(props: {
  jobId: string
  schedules: JobSchedule[]
  state: JobStateFile
  now: Date
}): { steps: JobScheduleStep[] } {
  const install = props.state.jobs[props.jobId]
  if (!install?.on) return { steps: [] }
  const steps = props.schedules.flatMap((schedule): JobScheduleStep[] => {
    const { after } = countsFrom({
      jobId: props.jobId,
      schedule,
      state: props.state,
    })
    if (!after) return []
    const { at: first } = nextCronRun({ cron: schedule.cron, after })
    if (!first || first.getTime() > props.now.getTime()) return []
    const { at: latest } = previousCronRun({ cron: schedule.cron, atOrBefore: props.now })
    const due = latest && latest.getTime() >= first.getTime() ? latest : first
    if (props.now.getTime() - due.getTime() > CATCH_UP_MS)
      return [{ kind: 'skip', jobId: props.jobId, schedule, dueAt: due.toISOString() }]
    const missedEarlier =
      due.getTime() > first.getTime() &&
      props.now.getTime() - first.getTime() > CATCH_UP_MS
        ? [
            {
              kind: 'skip' as const,
              jobId: props.jobId,
              schedule,
              dueAt: first.toISOString(),
            },
          ]
        : []
    return [
      ...missedEarlier,
      { kind: 'fire', jobId: props.jobId, schedule, dueAt: due.toISOString() },
    ]
  })
  return { steps }
}

/** When a schedule runs next, given what has already run. */
export function nextScheduleRun(props: {
  jobId: string
  schedule: JobSchedule
  state: JobStateFile
  now: Date
}): { at: Date | null } {
  const { after } = countsFrom(props)
  return nextCronRun({
    cron: props.schedule.cron,
    after: after && after > props.now ? after : props.now,
  })
}
