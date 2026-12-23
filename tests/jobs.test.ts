import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { jobSource } from '../desktop/scheduler/jobSource/jobSource'
import { createScheduler, schedulerEnabled } from '../desktop/scheduler/scheduler'
import {
  addJob,
  claimDueJobRuns,
  ensureDefaultJobs,
  peekJobSchedules,
  recordJobRunFailed,
  recordJobRunStarted,
  removeJob,
  setJobOn,
} from '../src/modules/jobs/core/jobActions/jobActions'
import { builtinJobFiles } from '../src/modules/jobs/core/builtinJobs/builtinJobs'
import {
  cronProblem,
  nextCronRun,
  previousCronRun,
} from '../src/modules/jobs/core/nextCronRun/nextCronRun'
import { formatNextRun } from '../src/modules/jobs/core/formatNextRun/formatNextRun'
import { isHabitOnlyJob } from '../src/modules/jobs/core/parseJob/parseJob'
import { jobSetupBrief } from '../src/modules/jobs/core/jobBriefs/jobBriefs'
import { jobWorkFolder } from '../src/modules/jobs/core/jobPaths/jobPaths'
import { listJobs } from '../src/modules/jobs/core/listJobs/listJobs'
import {
  listJobSummaries,
  readJobDetail,
} from '../src/modules/jobs/core/jobViews/jobViews'
import { planJobSchedules } from '../src/modules/jobs/core/jobSchedules/jobSchedules'
import { readJobHabits } from '../src/modules/jobs/core/jobHabits/jobHabits'
import { readJobState } from '../src/modules/jobs/core/jobState/jobState'
import {
  isGmailConnected,
  writePersonalConnections,
} from '../src/modules/personalConnections/core/gmailStore/gmailStore'
import { resolveGmailCapability } from '../src/modules/personalConnections/server/gmailCapability/gmailCapability'
import {
  isPersonalPhoneApiRequestAllowed,
  isPhoneApiRequestAllowed,
} from '../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess'
import {
  agentConversationSchema,
  PERSONAL_ASSISTANT_TYPE_ID,
} from '../src/schemas/agentType.schema'
import type { JobStateFile } from '../src/schemas/job.schema'

const temporary = (): string => mkdtempSync(join(tmpdir(), 'ac-jobs-'))

const writeJob = (root: string, id: string, markdown: string) => {
  const folder = join(root, '.agent-center', 'jobs', id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'JOB.md'), markdown)
}

const writeSchedules = (root: string, id: string, data: unknown) => {
  const { folder } = jobWorkFolder({ root, id })
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'schedules.json'), JSON.stringify(data))
}

const weekdayNine = {
  schedules: [{ id: 'morning', title: 'Weekdays at 9:00', cron: '0 9 * * 1-5' }],
}

const customJob = `---
name: Inbox zero
icon: 📥
description: Keeps triage calm: summarizes what waits.
color: #3a7a5c
---

## About

Reads your inbox once a day.

## What it sets up

- Schedule: Weekdays at 8:30

## Setting it up

1. Ask which labels matter.

## Each run

1. Summarize unread messages.
`

test('every built-in job parses, including morning-email-brief, and habit-only is detected', async () => {
  const { jobs, errors } = await listJobs({ root: temporary() })
  assert.deepEqual(errors, [])
  assert.equal(jobs.length, builtinJobFiles.length)
  assert.ok(jobs.some((job) => job.id === 'morning-email-brief'))
  const habit = jobs.find((job) => job.id === 'show-a-few-options')!
  assert.equal(isHabitOnlyJob({ job: habit }), true)
  const standup = jobs.find((job) => job.id === 'daily-standup')!
  assert.equal(isHabitOnlyJob({ job: standup }), false)
})

test('custom jobs add to the built-ins and replace one with the same id', async () => {
  const root = temporary()
  writeJob(root, 'inbox-zero', customJob)
  writeJob(root, 'daily-standup', customJob.replace('Inbox zero', 'My standup'))
  writeJob(root, 'Bad_Name', customJob)
  const { jobs, errors } = await listJobs({ root })
  const standup = jobs.find((job) => job.id === 'daily-standup')
  assert.equal(standup?.name, 'My standup')
  assert.equal(standup?.source, 'custom')
  assert.equal(standup?.overridesBuiltIn, true)
  assert.ok(jobs.some((job) => job.id === 'inbox-zero' && job.source === 'custom'))
  assert.equal(errors.length, 1)
})

test('cron validation rejects malformed tokens and previousCronRun finds latest match', () => {
  assert.match(cronProblem({ cron: '0 9 * *' }).problem ?? '', /five fields/)
  assert.match(cronProblem({ cron: '0,,5 9 * * *' }).problem ?? '', /minute/)
  assert.match(cronProblem({ cron: '0, 9 * * *' }).problem ?? '', /minute/)
  assert.match(cronProblem({ cron: '1- 9 * * *' }).problem ?? '', /minute/)
  assert.match(cronProblem({ cron: '*/5/2 * * * *' }).problem ?? '', /too many/)
  assert.match(cronProblem({ cron: '1-5-7 * * * *' }).problem ?? '', /too many/)
  assert.equal(cronProblem({ cron: '0 9 * * sun,sat' }).problem, null)
  assert.deepEqual(
    nextCronRun({ cron: '0 9 * * 1-5', after: new Date(2027, 11, 17, 10, 0) }).at,
    new Date(2027, 11, 20, 9, 0),
  )
  assert.deepEqual(
    previousCronRun({ cron: '0 9 * * *', atOrBefore: new Date(2027, 2, 12, 10, 0) }).at,
    new Date(2027, 2, 12, 9, 0),
  )
})

test('multi-day sleep skips older missed run while still firing a recent due run', () => {
  const schedule = { id: 'morning', title: 'Mornings', cron: '0 9 * * *' }
  const state: JobStateFile = {
    schemaVersion: 1,
    jobs: {
      standup: {
        on: true,
        addedAt: new Date(2027, 2, 8, 9, 0).toISOString(),
        onSince: new Date(2027, 2, 8, 9, 0).toISOString(),
      },
    },
    schedules: {
      'standup:morning': { lastRunAt: new Date(2027, 2, 8, 9, 0).toISOString() },
    },
    runs: [],
  }
  const steps = planJobSchedules({
    jobId: 'standup',
    schedules: [schedule],
    state,
    now: new Date(2027, 2, 10, 10, 0),
  }).steps
  assert.deepEqual(
    steps.map((step) => ({ kind: step.kind, dueAt: step.dueAt })),
    [
      { kind: 'skip', dueAt: new Date(2027, 2, 9, 9, 0).toISOString() },
      { kind: 'fire', dueAt: new Date(2027, 2, 10, 9, 0).toISOString() },
    ],
  )
})

test('adding, claiming, recording failed runs, pausing, and removing a job', async () => {
  const root = temporary()
  const added = new Date(2027, 2, 9, 20, 0)
  const result = await addJob({ root, id: 'daily-standup', now: added })
  assert.equal(result.needsSetup, true)

  writeSchedules(root, 'daily-standup', weekdayNine)
  const nine = new Date(2027, 2, 10, 9, 0, 20)
  assert.equal((await peekJobSchedules({ root, now: nine })).due, true)
  const claimed = await claimDueJobRuns({ root, now: nine })
  assert.equal(claimed.runs.length, 1)
  assert.equal((await claimDueJobRuns({ root, now: nine })).runs.length, 0)

  await recordJobRunStarted({
    root,
    jobId: 'daily-standup',
    scheduleId: 'morning',
    conversationId: 'run-1',
    now: nine,
  })
  await recordJobRunFailed({
    root,
    jobId: 'daily-standup',
    scheduleId: 'morning',
    error: 'Provider offline',
    now: nine,
  })

  const { job } = await readJobDetail({
    root,
    id: 'daily-standup',
    conversations: [],
    now: nine,
  })
  assert.equal(job?.runs[0]?.outcome, 'failed')
  assert.equal(job?.runs[0]?.title, 'Failed: Provider offline')
  assert.equal(job?.workFolder, '.agent-center/job-work/daily-standup')

  await setJobOn({ root, id: 'daily-standup', on: false })
  assert.equal((await peekJobSchedules({ root, now: nine })).active, false)
  await removeJob({ root, id: 'daily-standup' })
  assert.equal((await readJobState({ root })).state.jobs['daily-standup'], undefined)
})

test('habits require seen wording, flag edits, and formatNextRun handles past dates', async () => {
  const root = temporary()
  const initial = `---\nname: Focus\nicon: 🎯\ndescription: Stay focused.\n---\n\n## Habit\n\nFirst wording.\n`
  writeJob(root, 'focus', initial)
  await assert.rejects(
    addJob({ root, id: 'focus', seen: { name: 'Focus', habit: 'Wrong' } }),
    /wording/,
  )
  await addJob({ root, id: 'focus', seen: { name: 'Focus', habit: 'First wording.' } })
  const { prompt } = await readJobHabits({ root })
  assert.ok(prompt?.includes('First wording.'))
  await setJobOn({ root, id: 'focus', on: false })
  writeJob(root, 'focus', initial.replace('First wording.', 'Updated wording.'))
  const { jobs } = await listJobSummaries({ root, conversations: [] })
  assert.equal(jobs.find((job) => job.id === 'focus')?.habitChanged, true)

  const past = formatNextRun({
    at: new Date(2027, 2, 8, 9, 0).toISOString(),
    now: new Date(2027, 2, 10, 9, 0),
  }).text
  assert.match(past, /8/)
})

test('setup brief, conversation subjects, and Gmail capability isolation', async () => {
  const root = temporary()
  const { jobs } = await listJobs({ root })
  const standup = jobs.find((job) => job.id === 'daily-standup')!
  const { message } = jobSetupBrief({
    job: standup,
    workFolder: '/global/.agent-center/job-work/daily-standup',
  })
  assert.ok(message.includes('schedules.json'))

  const baseConversation = {
    schemaVersion: 1 as const,
    id: 'c-1',
    typeId: PERSONAL_ASSISTANT_TYPE_ID,
    typeName: 'Personal Assistant',
    systemPrompt: 'p',
    modelId: 'm',
    effort: 'medium',
    messages: [],
    createdAt: 'now',
    updatedAt: 'now',
  }
  assert.ok(
    agentConversationSchema.safeParse({
      ...baseConversation,
      subject: { kind: 'job', jobId: 'daily-standup', purpose: 'run' },
    }).success,
  )

  // Gmail capability attaches only when connected AND conversation is Personal Assistant.
  assert.equal((await isGmailConnected({ root })).connected, false)
  assert.equal(
    (await resolveGmailCapability({ root, conversation: baseConversation })).server,
    null,
  )
  await writePersonalConnections({
    root,
    connections: {
      schemaVersion: 1,
      gmail: {
        email: 'me@example.com',
        clientId: 'client-123',
        connectedAt: '2027-01-01T00:00:00.000Z',
      },
    },
  })
  assert.equal((await isGmailConnected({ root })).connected, true)
  const personalCap = await resolveGmailCapability({
    root,
    conversation: baseConversation,
  })
  assert.equal(personalCap.server?.name, 'agent-center-gmail')
  const taskCap = await resolveGmailCapability({
    root,
    conversation: { ...baseConversation, typeId: 'task' },
  })
  assert.equal(taskCap.server, null)
})

test('job scheduler fires global root, reports per-run errors, and refreshes status', async () => {
  assert.equal(schedulerEnabled({ build: 'everyday', env: {} }).enabled, true)
  assert.equal(schedulerEnabled({ build: 'dev', env: {} }).enabled, false)
  assert.equal(
    schedulerEnabled({ build: 'dev', env: { AGENT_CENTER_JOB_SCHEDULER: '1' } }).enabled,
    true,
  )

  const errors: string[] = []
  let peeks = 0
  const calls: { url: string; token: string | null }[] = []
  const scheduler = createScheduler({
    sources: [
      jobSource({
        globalRoot: () => '/global',
        peek: async () => {
          peeks += 1
          return peeks === 1
            ? {
                due: true,
                active: true,
                next: { at: '2027-03-10T09:00:00.000Z', jobName: 'Daily standup' },
              }
            : {
                due: false,
                active: true,
                next: { at: '2027-03-11T09:00:00.000Z', jobName: 'Daily standup' },
              }
        },
      }),
    ],
    serverFor: async () => ({ url: 'http://server/global', hostToken: 'secret' }),
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, token: new Headers(init.headers).get('x-agent-center-host') })
      return new Response(
        JSON.stringify({ runs: [{ jobId: 'daily-standup', error: 'boom' }] }),
        { status: 200 },
      )
    }) as typeof fetch,
    reportError: (error) =>
      errors.push(error instanceof Error ? error.message : String(error)),
  })
  await scheduler.tick()
  assert.deepEqual(calls, [
    { url: 'http://server/global/api/jobs/scheduled-runs', token: 'secret' },
  ])
  assert.equal(peeks, 2)
  assert.deepEqual(scheduler.status().next, {
    at: '2027-03-11T09:00:00.000Z',
    label: 'Daily standup',
  })
  assert.equal(errors.length, 1)
  assert.match(errors[0]!, /boom/)
})

test('phone API allowlist grants Job routes and blocks scheduled-runs', () => {
  for (const allowed of [isPhoneApiRequestAllowed, isPersonalPhoneApiRequestAllowed]) {
    assert.equal(allowed({ method: 'GET', pathname: '/api/jobs' }).allowed, true)
    for (const action of ['on', 'run'])
      assert.equal(
        allowed({ method: 'POST', pathname: `/api/jobs/daily-standup/${action}` })
          .allowed,
        true,
      )
    assert.equal(
      allowed({ method: 'POST', pathname: '/api/jobs/scheduled-runs' }).allowed,
      false,
    )
  }
})

test('ensureDefaultJobs seeds built-in jobs with schedules once and respects removal', async () => {
  const root = temporary()
  await ensureDefaultJobs({ root })
  const { jobs } = await listJobSummaries({ root, conversations: [] })
  assert.equal(jobs.length, builtinJobFiles.length)
  assert.ok(jobs.every((job) => job.state === 'off'))

  await setJobOn({ root, id: 'daily-standup', on: true })
  const { job: standup } = await readJobDetail({
    root,
    id: 'daily-standup',
    conversations: [],
  })
  assert.equal(standup?.state, 'on')
  assert.equal(standup?.schedules.length, 1)

  await removeJob({ root, id: 'weekly-step-back' })
  await ensureDefaultJobs({ root })
  const { jobs: after } = await listJobSummaries({ root, conversations: [] })
  assert.equal(after.find((job) => job.id === 'weekly-step-back')?.state, 'add')
})
