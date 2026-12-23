import { z } from 'zod'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import { isTrustedHostRequest } from '../../../handoffs/server/handoffRoutes/handoffRoutes'
import {
  addJob,
  claimDueJobRuns,
  ensureDefaultJobs,
  linkJobSetupConversation,
  recordJobRunFailed,
  recordJobRunStarted,
  removeJob,
  setJobOn,
} from '../../core/jobActions/jobActions'
import { findJob } from '../../core/listJobs/listJobs'
import { jobRunMessage, jobRunTitle, jobSetupBrief } from '../../core/jobBriefs/jobBriefs'
import { jobWorkFolder } from '../../core/jobPaths/jobPaths'
import { listJobSummaries, readJobDetail } from '../../core/jobViews/jobViews'
import { readJobSchedules } from '../../core/jobSchedules/jobSchedules'
import { readJobState } from '../../core/jobState/jobState'
import { startJobConversation } from '../startJobConversation/startJobConversation'

/**
 * Job endpoints for Personal Assistant. Handlers validate, call the jobs core,
 * and broadcast `jobs-changed`. Firing schedules needs the desktop host token,
 * so an agent can't start runs in a loop.
 */

const jobPath = (suffix = '') =>
  new RegExp(`^/api/jobs/([a-z0-9][a-z0-9-]{0,63})${suffix}$`)

const seenHabitSchema = z
  .object({
    name: z.string().max(200).optional(),
    habit: z.string().max(4_000).optional(),
  })
  .strict()

const setOnSchema = seenHabitSchema.extend({ on: z.boolean() }).strict()

const newJobSchema = z.object({ text: z.string().trim().max(4_000).optional() }).strict()

const runJobSchema = z
  .object({ scheduleId: z.string().trim().min(1).max(64).optional() })
  .strict()

const parse = async <T>(props: {
  schema: z.ZodType<T>
  request: RouteProps['request']
  message: string
}): Promise<T> => {
  const parsed = props.schema.safeParse(await readBody({ request: props.request }))
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: props.message,
    })
  return parsed.data
}

const changed = (props: RouteProps) =>
  props.broadcast({ type: 'jobs-changed', at: new Date().toISOString() })

const conversations = async (props: RouteProps) =>
  (await props.conversationSummaries.list()).summaries

/** Starts one run of a job and records it. */
async function startRun(props: {
  route: RouteProps
  job: NonNullable<Awaited<ReturnType<typeof findJob>>['job']>
  scheduleId?: string
  now: Date
}): Promise<{ conversationId: string }> {
  const root = props.route.options.root
  const { schedules } = await readJobSchedules({ root, id: props.job.id })
  const schedule = schedules.find((item) => item.id === props.scheduleId)
  const { folder } = jobWorkFolder({ root, id: props.job.id })
  const { conversationId } = await startJobConversation({
    root,
    conversationRunner: props.route.conversationRunner,
    title: jobRunTitle({ job: props.job, at: props.now }).title,
    message: jobRunMessage({ job: props.job, schedule, workFolder: folder }).message,
    subject: {
      kind: 'job',
      jobId: props.job.id,
      purpose: 'run',
      ...(schedule ? { scheduleId: schedule.id } : {}),
    },
  })
  await recordJobRunStarted({
    root,
    jobId: props.job.id,
    ...(schedule ? { scheduleId: schedule.id } : {}),
    conversationId,
    now: props.now,
  })
  return { conversationId }
}

export const jobRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/jobs',
    handle: async (props) => {
      await ensureDefaultJobs({ root: props.options.root })
      sendJson({
        response: props.response,
        status: 200,
        body: await listJobSummaries({
          root: props.options.root,
          conversations: await conversations(props),
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/jobs/new',
    handle: async (props) => {
      const body = await parse({
        schema: newJobSchema,
        request: props.request,
        message: 'Describe the job in at most 4,000 characters.',
      })
      const { conversationId } = await startJobConversation({
        root: props.options.root,
        conversationRunner: props.conversationRunner,
        title: 'New job',
        message: body.text
          ? `Help me write a new job for my Personal Assistant: ${body.text}`
          : 'Help me write a new job for my Personal Assistant. Ask me what recurring task or habit I want to set up.',
      })
      sendJson({ response: props.response, status: 201, body: { conversationId } })
    },
  },
  {
    method: 'POST',
    path: '/api/jobs/scheduled-runs',
    handle: async (props) => {
      if (
        !isTrustedHostRequest({
          request: props.request,
          hostToken: props.publishingHostToken,
        }).trusted
      )
        throw new AgentCenterError({
          code: ERROR_CODES.repositoryBoundary,
          message:
            'Only the Agent Center desktop host fires job schedules. Use Run now to start a run.',
        })
      const root = props.options.root
      const now = new Date()
      const { runs, skipped } = await claimDueJobRuns({ root, now })
      const started = await Promise.all(
        runs.map((run) =>
          startRun({ route: props, job: run.job, scheduleId: run.schedule.id, now })
            .then(({ conversationId }) => ({ jobId: run.job.id, conversationId }))
            .catch(async (error: unknown) => {
              const message = error instanceof Error ? error.message : String(error)
              await recordJobRunFailed({
                root,
                jobId: run.job.id,
                scheduleId: run.schedule.id,
                error: message,
                now,
              }).catch(() => undefined)
              return { jobId: run.job.id, error: message }
            }),
        ),
      )
      if (runs.length || skipped > 0) changed(props)
      sendJson({ response: props.response, status: 200, body: { runs: started } })
    },
  },
  {
    method: 'GET',
    path: jobPath(),
    handle: async (props) => {
      await ensureDefaultJobs({ root: props.options.root })
      const { job } = await readJobDetail({
        root: props.options.root,
        id: props.match[1],
        conversations: await conversations(props),
      })
      if (!job)
        throw new AgentCenterError({
          code: ERROR_CODES.selectionNotFound,
          message: `There is no job ${props.match[1]}.`,
        })
      sendJson({ response: props.response, status: 200, body: { job } })
    },
  },
  {
    method: 'POST',
    path: jobPath('/add'),
    handle: async (props) => {
      const seen = await parse({
        schema: seenHabitSchema,
        request: props.request,
        message: 'The job could not be added.',
      })
      const root = props.options.root
      const { job, needsSetup, workFolder } = await addJob({
        root,
        id: props.match[1],
        seen,
      })
      let conversationId: string | undefined
      if (needsSetup) {
        try {
          conversationId = (
            await startJobConversation({
              root,
              conversationRunner: props.conversationRunner,
              title: `Set up ${job.name}`,
              message: jobSetupBrief({ job, workFolder }).message,
              subject: { kind: 'job', jobId: job.id, purpose: 'setup' },
            })
          ).conversationId
        } catch (error) {
          await removeJob({ root, id: job.id })
          throw error
        }
        await linkJobSetupConversation({ root, id: job.id, conversationId })
      }
      changed(props)
      sendJson({
        response: props.response,
        status: 200,
        body: conversationId ? { conversationId } : {},
      })
    },
  },
  {
    method: 'POST',
    path: jobPath('/on'),
    handle: async (props) => {
      const body = await parse({
        schema: setOnSchema,
        request: props.request,
        message: 'Say whether the job is on.',
      })
      await setJobOn({
        root: props.options.root,
        id: props.match[1],
        on: body.on,
        seen: { name: body.name, habit: body.habit },
      })
      changed(props)
      sendJson({ response: props.response, status: 200, body: { on: body.on } })
    },
  },
  {
    method: 'POST',
    path: jobPath('/run'),
    handle: async (props) => {
      const body = await parse({
        schema: runJobSchema,
        request: props.request,
        message: 'Choose a valid schedule to run.',
      })
      const root = props.options.root
      const { job } = await findJob({ root, id: props.match[1] })
      const { state } = await readJobState({ root })
      if (!job || !state.jobs[props.match[1]])
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Add the job before running it.',
        })
      if (!job.eachRun && !job.setup)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            'A habit has no runs: it applies to every conversation while it is on.',
        })
      const { schedules } = await readJobSchedules({ root, id: job.id })
      if (
        body.scheduleId &&
        !schedules.some((schedule) => schedule.id === body.scheduleId)
      )
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: `There is no schedule ${body.scheduleId} on ${job.name}.`,
        })
      const { conversationId } = await startRun({
        route: props,
        job,
        scheduleId: body.scheduleId ?? schedules[0]?.id,
        now: new Date(),
      })
      changed(props)
      sendJson({ response: props.response, status: 201, body: { conversationId } })
    },
  },
  {
    method: 'DELETE',
    path: jobPath(),
    handle: async (props) => {
      await removeJob({ root: props.options.root, id: props.match[1] })
      changed(props)
      sendJson({ response: props.response, status: 200, body: { removed: true } })
    },
  },
]
