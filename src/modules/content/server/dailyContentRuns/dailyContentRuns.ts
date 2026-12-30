import { randomUUID } from 'node:crypto'
import {
  resolveActivityProject,
  type ActivityProject,
} from '../../../../core/activity/projectActivity/projectActivity'
import type { RouteServices } from '../../../../server/api/routeContext/routeContext'
import { contentFieldsSchema } from '../../../../schemas/content.schema'
import { readContentScheduling } from '../../core/scheduling/contentScheduling/contentScheduling'
import {
  dailyContentTiming,
  localContentDay,
} from '../../core/scheduling/dailyContentTiming/dailyContentTiming'
import { mutateDailyContentState } from '../../core/scheduling/dailyContentState/dailyContentState'
import { readPublishesHere } from '../../core/publishing/publishingPublisher/publishingPublisher'
import { readPostSchedules } from '../../core/publishing/postSchedule/postSchedule'
import {
  mutateContent,
  queryContentIndex,
} from '../../core/content/contentIndex/contentIndex'
import { postConversation } from '../../core/content/postConversation/postConversation'

/** Claims a day before starting agents. Failures remain visible and are never automatically retried. */
export async function runDailyContent(props: {
  root: string
  conversationRunner: Pick<RouteServices['conversationRunner'], 'send'>
  now?: Date
}) {
  if (!readPublishesHere({ repositoryRoot: props.root }).publishes) return { started: 0 }
  const now = props.now ?? new Date()
  const { effective } = await readContentScheduling({ root: props.root })
  const { result: timing } = await mutateDailyContentState({
    root: props.root,
    mutate: (state) => {
      const timing = dailyContentTiming({
        settings: effective,
        now,
        lastDay: state.runs.at(-1)?.day,
      })
      if (!timing.due || state.runs.some((run) => run.day === timing.day)) return null
      state.runs.push({
        day: timing.day,
        at: now.toISOString(),
        status: timing.slots.length ? 'started' : 'skipped',
        conversationIds: [],
      })
      return timing
    },
  })
  if (!timing) return { started: 0 }
  let started = 0
  try {
    const { project } = await resolveActivityProject({ root: props.root })
    const { sends } = await readPostSchedules({ project })
    const dayOf = (at: string) =>
      localContentDay({ now: new Date(at), timeZone: effective.timeZone }).day
    const { planned } = plannedPostsByDay({ project, sends, dayOf })
    const remaining = { ...timing.perDay }
    Object.keys(remaining).forEach((day) => {
      remaining[day] = Math.max(0, remaining[day]! - (planned.get(day)?.size ?? 0))
    })
    const slots = timing.slots.filter((at) => {
      if (sends.some((send) => Date.parse(send.scheduledAt) === Date.parse(at)))
        return false
      const day = dayOf(at)
      if (!remaining[day]) return false
      remaining[day] -= 1
      return true
    })
    for (const scheduledAt of slots) {
      const title = `Daily post · ${dayOf(scheduledAt)} · ${scheduledAt.slice(11, 16)} UTC`
      const result = await mutateContent({
        project,
        createId: randomUUID(),
        request: {
          action: 'create',
          category: 'posts',
          fields: contentFieldsSchema.parse({ title, type: 'social', status: 'draft' }),
          body: '',
        },
      })
      if (!('entry' in result)) throw new Error('Could not create the daily draft.')
      const { conversation } = await postConversation({
        root: props.root,
        project,
        contentId: result.entry.id,
        title,
        create: true,
      })
      if (!conversation)
        throw new Error('Could not create the Content Agent conversation.')
      await mutateDailyContentState({
        root: props.root,
        mutate: (state) => {
          state.runs
            .find((run) => run.day === timing.day)!
            .conversationIds.push(conversation.id)
        },
      })
      await props.conversationRunner.send({
        conversationId: conversation.id,
        message: [
          `Complete this automatically generated draft at ${result.entry.path} (post ${result.entry.id}).`,
          `Use this project's content strategy, writing preferences and relevant recent context. Write about development work that no other post or draft covers yet, with a topic distinct from the other posts and drafts. Work only on this post; do not create additional posts.`,
          'If there is no new development work left to write about, set this post to `status: archived` with no schedule and say so. Do not repeat a topic another post already covers.',
          `The intended publication time is ${scheduledAt}, in time zone ${effective.timeZone}.`,
          'When the draft is complete, propose its publishing schedule in the post front matter using the existing Content Studio workflow, with one entry at that time for every publishing destination configured for this project. Leave scheduling to Agent Center; do not publish immediately or bypass confirmation settings.',
          'If that publication time has passed by the time you finish, leave the post as a draft with no schedule and explain why. If context or destinations are missing, leave a draft and report what is needed.',
        ].join('\n\n'),
      })
      started += 1
    }
    return { started }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await mutateDailyContentState({
      root: props.root,
      mutate: (state) => {
        const run = state.runs.find((item) => item.day === timing.day)!
        run.status = 'failed'
        run.error = message.slice(0, 2000)
      },
    })
    throw error
  }
}

/** Distinct posts already planned, scheduled or published on each local day. */
function plannedPostsByDay(props: {
  project: ActivityProject
  sends: { contentId: string; scheduledAt: string }[]
  dayOf: (at: string) => string
}) {
  const planned = new Map<string, Set<string>>()
  const add = (day: string, id: string) => {
    if (!planned.has(day)) planned.set(day, new Set())
    planned.get(day)!.add(id)
  }
  props.sends.forEach((send) => add(props.dayOf(send.scheduledAt), send.contentId))
  let offset: number | undefined = 0
  while (offset !== undefined) {
    const page = queryContentIndex({
      projects: [props.project],
      filters: { limit: 200, offset },
    })
    page.entries.forEach((entry) => {
      if (!entry.id) return
      entry.publications.forEach((publication) => {
        const at =
          publication.status === 'published'
            ? publication.publishedAt
            : publication.status === 'scheduled'
              ? publication.scheduledAt
              : undefined
        if (at) add(props.dayOf(at), String(entry.id))
      })
    })
    offset = page.nextOffset
  }
  return { planned }
}
