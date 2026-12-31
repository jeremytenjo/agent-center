import {
  resolveActivityProject,
  type ActivityProject,
} from '../../../../core/activity/projectActivity/projectActivity'
import type { RouteServices } from '../../../../server/api/routeContext/routeContext'
import { createAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { CONTENT_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import { readContentScheduling } from '../../core/scheduling/contentScheduling/contentScheduling'
import {
  dailyContentTiming,
  localContentDay,
  openPostingSlots,
} from '../../core/scheduling/dailyContentTiming/dailyContentTiming'
import { mutateDailyContentState } from '../../core/scheduling/dailyContentState/dailyContentState'
import { readPublishesHere } from '../../core/publishing/publishingPublisher/publishingPublisher'
import {
  readOtherProjectsSends,
  readPostSchedules,
} from '../../core/publishing/postSchedule/postSchedule'
import { publishingAccounts } from '../../core/publishing/publishingAccounts/publishingAccounts'
import { spreadPostingSlots } from '../../core/scheduling/spreadPostingSlots/spreadPostingSlots'
import { queryContentIndex } from '../../core/content/contentIndex/contentIndex'

/** How far ahead the run offers posting slots for one batch of drafts. */
const SLOT_DAYS = 30

/**
 * Claims a day, then starts one Content Agent conversation (the type's preferred
 * model) that drafts every post worth writing from that day's work and schedules
 * them in order into the open slots. Failures stay visible and are never retried.
 */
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
      // The work to review starts where the previous run left off, or a day back.
      const since =
        state.runs.at(-1)?.at ?? new Date(now.getTime() - 86_400_000).toISOString()
      state.runs.push({
        day: timing.day,
        at: now.toISOString(),
        status: 'started',
        conversationIds: [],
      })
      return { ...timing, since }
    },
  })
  if (!timing) return { started: 0 }
  try {
    const { project } = await resolveActivityProject({ root: props.root })
    const { sends } = await readPostSchedules({ project })
    const dayOf = (at: string) =>
      localContentDay({ now: new Date(at), timeZone: effective.timeZone }).day
    const { planned } = plannedPostsByDay({ project, sends, dayOf })
    const taken = (at: string) =>
      sends.some((send) => Date.parse(send.scheduledAt) === Date.parse(at))
    const open = openPostingSlots({
      settings: effective,
      now,
      days: SLOT_DAYS,
      plannedOn: (day) => planned.get(day)?.size ?? 0,
      taken,
    })
    // Keep clear of other projects posting to the same destinations.
    const { slots } = spreadPostingSlots({
      slots: open.slots,
      destinations: new Set(
        publishingAccounts({ project })
          .list()
          .accounts.filter((account) => account.connected)
          .map((account) => account.destination),
      ),
      others: readOtherProjectsSends({ project }).sends,
      taken,
    })
    if (!slots.length) {
      await mutateDailyContentState({
        root: props.root,
        mutate: (state) => {
          state.runs.find((run) => run.day === timing.day)!.status = 'skipped'
        },
      })
      return { started: 0 }
    }
    const conversation = await createAgentConversation({
      root: props.root,
      id: `daily-content-${timing.day}`,
      input: {
        typeId: CONTENT_AGENT_TYPE_ID,
        title: `Daily posts · ${timing.day}`,
        // Lists it under Scheduled and keeps it from becoming one post's chat.
        subject: { kind: 'daily-content', day: timing.day },
      },
    })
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
      message: dailyContentMessage({
        day: timing.day,
        since: timing.since,
        now: now.toISOString(),
        timeZone: effective.timeZone,
        slots,
      }),
    })
    return { started: 1 }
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

function dailyContentMessage(props: {
  day: string
  since: string
  now: string
  timeZone: string
  slots: string[]
}) {
  return [
    `This is the daily content run for ${props.day} (time zone ${props.timeZone}).`,
    `1. Review the development work done since the previous daily run, from ${props.since} to ${props.now}: the commits on main in that window (for example \`git log main --since=${props.since}\`) and the posts already under content/posts.`,
    "2. Write one draft post for each distinct change worth sharing that no existing post or draft covers, following this project's writing preferences and your usual post workflow. If nothing new is worth a post, create none and say so.",
    '3. Order the new posts, strongest first, and give them these open slots in order, one post per slot:',
    props.slots.map((at) => `- ${at}`).join('\n'),
    "4. Schedule each post in its front matter with one entry at its slot for every publishing destination configured for this project. Leave posts beyond the listed slots as drafts without a schedule. Leave sending to Agent Center's publishing queue: do not publish now or bypass confirmation settings.",
    '5. Report each post with its slot, and any post left unscheduled and why.',
  ].join('\n\n')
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
