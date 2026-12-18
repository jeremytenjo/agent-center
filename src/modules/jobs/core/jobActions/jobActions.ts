import { access, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type { Job, JobInstall, JobSchedule } from '../../../../schemas/job.schema'
import { builtinDefaultSchedules } from '../builtinJobs/builtinJobs'
import { jobWorkFolder } from '../jobPaths/jobPaths'
import {
  nextScheduleRun,
  planJobSchedules,
  readJobSchedules,
  type JobScheduleStep,
} from '../jobSchedules/jobSchedules'
import {
  mutateJobState,
  readJobState,
  recordJobRun,
  scheduleKey,
} from '../jobState/jobState'
import { findJob, listJobs } from '../listJobs/listJobs'
import { isHabitOnlyJob } from '../parseJob/parseJob'

/** The habit text agents get, as the person saw it when switching the job on. */
export type SeenHabit = { name?: string; habit?: string }

async function requireJob(props: { root: string; id: string }): Promise<{ job: Job }> {
  const { job } = await findJob(props)
  if (!job)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: `There is no job ${props.id}.`,
    })
  return { job }
}

/**
 * Switching a habit on is agreeing to its words, so the caller sends the
 * wording it showed. The file is read again here, so a job edited between the
 * look and the click is refused instead of switched on unseen.
 */
function assertSeenHabit(props: { job: Job; seen: SeenHabit | undefined }): void {
  if (!props.job.habit) return
  if (props.seen?.habit === props.job.habit && props.seen.name === props.job.name) return
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message:
      "This job's habit isn't the wording you were shown: it has just changed. Look at it again, then switch it on.",
  })
}

const habitOf = (job: Job): JobInstall['habit'] =>
  job.habit ? { name: job.name, text: job.habit } : undefined

const fileExists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  )

/**
 * Seeds all built-in jobs as added by default (paused until switched on) with
 * their default TASK.md and schedules.json, once per global root. Removing a
 * built-in job later keeps it removed.
 */
export async function ensureDefaultJobs(props: {
  root: string
  now?: Date
}): Promise<void> {
  const { state: current } = await readJobState({ root: props.root }).catch(() => ({
    state: null,
  }))
  if (current?.seededDefaults) return
  const { jobs } = await listJobs({ root: props.root })
  const builtIns = jobs.filter((job) => job.source === 'built-in')
  await Promise.all(
    builtIns.map(async (job) => {
      if (isHabitOnlyJob({ job })) return
      const { folder } = jobWorkFolder({ root: props.root, id: job.id })
      await mkdir(folder, { recursive: true, mode: 0o700 })
      const taskPath = join(folder, 'TASK.md')
      if (job.eachRun && !(await fileExists(taskPath)))
        await writeFile(taskPath, `${job.eachRun.trim()}\n`, { mode: 0o600 })
      const schedulesPath = join(folder, 'schedules.json')
      const defaults = builtinDefaultSchedules[job.id]
      if (defaults?.length && !(await fileExists(schedulesPath)))
        await writeFile(
          schedulesPath,
          `${JSON.stringify({ schedules: defaults }, null, 2)}\n`,
          { mode: 0o600 },
        )
    }),
  )
  const now = (props.now ?? new Date()).toISOString()
  await mutateJobState({
    root: props.root,
    mutate: (state) => {
      if (state.seededDefaults) return
      builtIns.forEach((job) => {
        if (state.jobs[job.id]) return
        const habit = habitOf(job)
        state.jobs[job.id] = {
          on: false,
          addedAt: now,
          onSince: now,
          ...(habit ? { habit } : {}),
        }
      })
      state.seededDefaults = true
    },
  })
}

/**
 * Adds a job. A habit-only job is on at once; any other needs a setup
 * conversation, which the caller starts and links with
 * `linkJobSetupConversation`.
 */
export async function addJob(props: {
  root: string
  id: string
  seen?: SeenHabit
  now?: Date
}): Promise<{ job: Job; needsSetup: boolean; workFolder: string }> {
  const { job } = await requireJob(props)
  assertSeenHabit({ job, seen: props.seen })
  const now = (props.now ?? new Date()).toISOString()
  const needsSetup = !isHabitOnlyJob({ job })
  const { folder } = jobWorkFolder({ root: props.root, id: job.id })
  if (needsSetup) await mkdir(folder, { recursive: true, mode: 0o700 })
  await mutateJobState({
    root: props.root,
    mutate: (state) => {
      if (state.jobs[job.id])
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: `${job.name} is already added.`,
        })
      const habit = habitOf(job)
      state.jobs[job.id] = {
        on: true,
        addedAt: now,
        onSince: now,
        ...(habit ? { habit } : {}),
      }
    },
  })
  return { job, needsSetup, workFolder: folder }
}

/** Remembers the conversation that sets the job up, so its card can open it. */
export async function linkJobSetupConversation(props: {
  root: string
  id: string
  conversationId: string
}): Promise<void> {
  await mutateJobState({
    root: props.root,
    mutate: (state) => {
      const install = state.jobs[props.id]
      if (install) install.setupConversationId = props.conversationId
    },
  })
}

/**
 * Switches an added job on or off. Off pauses its schedules and stops its
 * habit; on resumes them from now, without catching up what was missed.
 */
export async function setJobOn(props: {
  root: string
  id: string
  on: boolean
  seen?: SeenHabit
  now?: Date
}): Promise<void> {
  const { job } = await requireJob(props)
  if (props.on) assertSeenHabit({ job, seen: props.seen })
  const now = (props.now ?? new Date()).toISOString()
  await mutateJobState({
    root: props.root,
    mutate: (state) => {
      const install = state.jobs[job.id]
      if (!install)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: `${job.name} isn't added yet.`,
        })
      install.on = props.on
      if (props.on) {
        install.onSince = now
        const habit = habitOf(job)
        if (habit) install.habit = habit
        else delete install.habit
      }
    },
  })
}

/**
 * Removes a job: its schedules stop and its habit goes. The work folder and
 * past runs stay, so adding it again keeps its memory.
 */
export async function removeJob(props: { root: string; id: string }): Promise<void> {
  await mutateJobState({
    root: props.root,
    mutate: (state) => {
      delete state.jobs[props.id]
      Object.keys(state.schedules)
        .filter((key) => key.startsWith(`${props.id}:`))
        .forEach((key) => delete state.schedules[key])
    },
  })
}

export type DueJobRun = {
  job: Job
  schedule: JobSchedule
  dueAt: string
  workFolder: string
}

/** Each on job's schedules, read from its work folder. */
async function onJobSchedules(props: {
  root: string
}): Promise<{ job: Job; schedules: JobSchedule[] }[]> {
  const { state } = await readJobState(props)
  const { jobs } = await listJobs(props)
  const on = jobs.filter((job) => state.jobs[job.id]?.on)
  return Promise.all(
    on.map(async (job) => ({
      job,
      schedules: (await readJobSchedules({ root: props.root, id: job.id })).schedules,
    })),
  )
}

/**
 * Whether any schedule is due now, without claiming it, whether any job has a
 * running schedule at all, and the next run.
 */
export async function peekJobSchedules(props: { root: string; now?: Date }): Promise<{
  due: boolean
  active: boolean
  next?: { at: string; jobName: string }
}> {
  const now = props.now ?? new Date()
  const { state } = await readJobState(props)
  const all = await onJobSchedules(props)
  const due = all.some(
    ({ job, schedules }) =>
      planJobSchedules({ jobId: job.id, schedules, state, now }).steps.length > 0,
  )
  const next = all
    .flatMap(({ job, schedules }) =>
      schedules.flatMap((schedule) => {
        const { at } = nextScheduleRun({ jobId: job.id, schedule, state, now })
        return at ? [{ at, jobName: job.name }] : []
      }),
    )
    .sort((left, right) => left.at.getTime() - right.at.getTime())[0]
  return {
    due,
    active: all.some(({ schedules }) => schedules.length > 0),
    ...(next ? { next: { at: next.at.toISOString(), jobName: next.jobName } } : {}),
  }
}

/**
 * Claims the runs due now under the state lock so a second caller finds
 * nothing to fire. Runs due too long ago are recorded as skipped.
 */
export async function claimDueJobRuns(props: {
  root: string
  now?: Date
}): Promise<{ runs: DueJobRun[]; skipped: number }> {
  const now = props.now ?? new Date()
  const all = await onJobSchedules(props)
  const { result } = await mutateJobState({
    root: props.root,
    mutate: (state) => {
      const steps: (JobScheduleStep & { job: Job })[] = all.flatMap(
        ({ job, schedules }) =>
          planJobSchedules({ jobId: job.id, schedules, state, now }).steps.map(
            (step) => ({
              ...step,
              job,
            }),
          ),
      )
      steps.forEach((step) => {
        state.schedules[
          scheduleKey({ jobId: step.jobId, scheduleId: step.schedule.id }).key
        ] = { lastRunAt: now.toISOString() }
        if (step.kind === 'skip')
          recordJobRun({
            state,
            run: {
              jobId: step.jobId,
              scheduleId: step.schedule.id,
              at: step.dueAt,
              outcome: 'skipped',
            },
          })
      })
      return {
        fire: steps.filter((step) => step.kind === 'fire'),
        skipped: steps.filter((step) => step.kind === 'skip').length,
      }
    },
  })
  return {
    runs: result.fire.map((step) => ({
      job: step.job,
      schedule: step.schedule,
      dueAt: step.dueAt,
      workFolder: jobWorkFolder({ root: props.root, id: step.job.id }).folder,
    })),
    skipped: result.skipped,
  }
}

/** Records a run's conversation, so the job counts it. */
export async function recordJobRunStarted(props: {
  root: string
  jobId: string
  scheduleId?: string
  conversationId: string
  now?: Date
}): Promise<void> {
  await mutateJobState({
    root: props.root,
    mutate: (state) =>
      recordJobRun({
        state,
        run: {
          jobId: props.jobId,
          ...(props.scheduleId ? { scheduleId: props.scheduleId } : {}),
          conversationId: props.conversationId,
          at: (props.now ?? new Date()).toISOString(),
          outcome: 'started',
        },
      }),
  })
}

/** Records a scheduled run that failed to start, so it appears in run history. */
export async function recordJobRunFailed(props: {
  root: string
  jobId: string
  scheduleId?: string
  error: string
  now?: Date
}): Promise<void> {
  await mutateJobState({
    root: props.root,
    mutate: (state) =>
      recordJobRun({
        state,
        run: {
          jobId: props.jobId,
          ...(props.scheduleId ? { scheduleId: props.scheduleId } : {}),
          at: (props.now ?? new Date()).toISOString(),
          outcome: 'failed',
          error: props.error.slice(0, 500),
        },
      }),
  })
}
