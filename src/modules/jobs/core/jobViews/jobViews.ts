import { relative } from 'node:path'

import type { AgentConversationSummary } from '../../../../core/agents/agentConversations/agentConversations'
import type {
  Job,
  JobDetail,
  JobRunView,
  JobState,
  JobStateFile,
  JobSummary,
} from '../../../../schemas/job.schema'
import { jobWorkFolder } from '../jobPaths/jobPaths'
import { nextScheduleRun, readJobSchedules } from '../jobSchedules/jobSchedules'
import { readJobState, scheduleKey } from '../jobState/jobState'
import { listJobs, type JobReadError } from '../listJobs/listJobs'
import { isHabitOnlyJob } from '../parseJob/parseJob'

const DAY_MS = 24 * 60 * 60_000
const stateOrder: Record<JobState, number> = { on: 0, settingUp: 1, off: 2, add: 3 }

type Schedules = Awaited<ReturnType<typeof readJobSchedules>>

function jobState(props: {
  job: Job
  state: JobStateFile
  schedules: Schedules
}): JobState {
  const install = props.state.jobs[props.job.id]
  if (!install) return 'add'
  if (!install.on) return 'off'
  const needsSchedule = !isHabitOnlyJob({ job: props.job })
  return needsSchedule && (!props.schedules.schedules.length || props.schedules.problem)
    ? 'settingUp'
    : 'on'
}

function summarize(props: {
  job: Job
  state: JobStateFile
  schedules: Schedules
  conversations: Map<string, AgentConversationSummary>
  now: Date
}): JobSummary {
  const { job, state, now } = props
  const install = state.jobs[job.id]
  const since = now.getTime() - 30 * DAY_MS
  const recent = state.runs.filter(
    (run) =>
      run.jobId === job.id &&
      run.outcome === 'started' &&
      new Date(run.at).getTime() >= since,
  )
  const current = jobState(props)
  const nextRunAt =
    current === 'on'
      ? props.schedules.schedules
          .map((schedule) => nextScheduleRun({ jobId: job.id, schedule, state, now }).at)
          .filter((at): at is Date => Boolean(at))
          .sort((left, right) => left.getTime() - right.getTime())[0]
      : undefined
  return {
    id: job.id,
    name: job.name,
    icon: job.icon,
    description: job.description,
    ...(job.by ? { by: job.by } : {}),
    ...(job.when ? { when: job.when } : {}),
    ...(job.color ? { color: job.color } : {}),
    source: job.source,
    ...(job.overridesBuiltIn ? { overridesBuiltIn: true } : {}),
    state: current,
    kind: isHabitOnlyJob({ job }) ? 'habit' : 'scheduled',
    ...(job.habit ? { habit: job.habit } : {}),
    ...(install && job.habit && install.habit?.text !== job.habit
      ? { habitChanged: true }
      : {}),
    ...(install?.setupConversationId
      ? { setupConversationId: install.setupConversationId }
      : {}),
    runsIn30Days: recent.length,
    neededYouIn30Days: recent.filter(
      (run) => run.conversationId && props.conversations.get(run.conversationId)?.unread,
    ).length,
    ...(nextRunAt ? { nextRunAt: nextRunAt.toISOString() } : {}),
    ...(install && props.schedules.problem ? { problem: props.schedules.problem } : {}),
  }
}

async function loadAll(props: { root: string }) {
  const [{ jobs, errors }, { state }] = await Promise.all([
    listJobs(props),
    readJobState(props),
  ])
  const schedules = new Map(
    await Promise.all(
      jobs.map(
        async (job) =>
          [job.id, await readJobSchedules({ root: props.root, id: job.id })] as const,
      ),
    ),
  )
  return { jobs, errors, state, schedules }
}

const byId = (conversations: AgentConversationSummary[]) =>
  new Map(conversations.map((conversation) => [conversation.id, conversation]))

/** Every job Personal Assistant sees, on first, then setting up, off, and not added. */
export async function listJobSummaries(props: {
  root: string
  conversations: AgentConversationSummary[]
  now?: Date
}): Promise<{ jobs: JobSummary[]; errors: JobReadError[] }> {
  const now = props.now ?? new Date()
  const { jobs, errors, state, schedules } = await loadAll(props)
  const conversations = byId(props.conversations)
  const summaries = jobs
    .map((job) =>
      summarize({
        job,
        state,
        schedules: schedules.get(job.id) ?? { schedules: [], found: false },
        conversations,
        now,
      }),
    )
    .sort(
      (left, right) =>
        stateOrder[left.state] - stateOrder[right.state] ||
        left.name.localeCompare(right.name),
    )
  return { jobs: summaries, errors }
}

/** One job with its about text, examples, schedules and recent runs. */
export async function readJobDetail(props: {
  root: string
  id: string
  conversations: AgentConversationSummary[]
  now?: Date
}): Promise<{ job: JobDetail | null }> {
  const now = props.now ?? new Date()
  const { jobs, state, schedules } = await loadAll(props)
  const job = jobs.find((candidate) => candidate.id === props.id)
  if (!job) return { job: null }
  const conversations = byId(props.conversations)
  const own = schedules.get(job.id) ?? { schedules: [], found: false }
  const summary = summarize({ job, state, schedules: own, conversations, now })
  const install = state.jobs[job.id]
  const runs: JobRunView[] = state.runs
    .filter((run) => run.jobId === job.id)
    .slice(-30)
    .reverse()
    .map((run) => {
      const conversation = run.conversationId
        ? conversations.get(run.conversationId)
        : undefined
      return {
        ...(run.conversationId ? { conversationId: run.conversationId } : {}),
        title:
          run.outcome === 'skipped'
            ? 'Skipped while Agent Center was closed'
            : run.outcome === 'failed'
              ? run.error
                ? `Failed: ${run.error}`
                : 'Failed to start'
              : (conversation?.title ?? job.name),
        at: run.at,
        outcome: run.outcome,
        ...(run.error ? { error: run.error } : {}),
        needsYou: Boolean(conversation?.unread),
        working: Boolean(conversation?.workingSince),
      }
    })
  return {
    job: {
      ...summary,
      ...(job.about ? { about: job.about } : {}),
      adds: job.adds,
      examples: job.examples,
      ...(install?.habit && install.habit.text !== job.habit
        ? { habitSwitchedOn: install.habit.text }
        : {}),
      ...(job.file ? { file: job.file } : {}),
      ...(install && !isHabitOnlyJob({ job })
        ? {
            workFolder: relative(
              props.root,
              jobWorkFolder({ root: props.root, id: job.id }).folder,
            ),
          }
        : {}),
      schedules: own.schedules.map((schedule) => {
        const last =
          state.schedules[scheduleKey({ jobId: job.id, scheduleId: schedule.id }).key]
            ?.lastRunAt
        const next =
          summary.state === 'on'
            ? nextScheduleRun({ jobId: job.id, schedule, state, now }).at
            : null
        return {
          ...schedule,
          paused: summary.state !== 'on',
          ...(next ? { nextRunAt: next.toISOString() } : {}),
          ...(last ? { lastRunAt: last } : {}),
        }
      }),
      runs,
    },
  }
}
