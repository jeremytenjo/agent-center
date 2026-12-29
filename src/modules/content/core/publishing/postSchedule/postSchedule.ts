import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import type { ContentMetadata } from '../../../../../schemas/content.schema'
import {
  loadContent,
  mutateContent,
  reconcileContent,
} from '../../content/contentIndex/contentIndex'

export type ScheduledSend = ContentMetadata['schedule'][number]
export type PostScheduledSend = ScheduledSend & { contentId: string }

/** Two sends are the same when they go to one destination at one moment. */
export const sameSend = (
  left: { destination: string; scheduledAt: string },
  right: { destination: string; scheduledAt: string },
): boolean =>
  left.destination === right.destination &&
  Date.parse(left.scheduledAt) === Date.parse(right.scheduledAt)

/** Whether a post already has a published record for this destination (and account, when known). */
export const isDestinationPublished = (props: {
  publications: Pick<
    ContentMetadata['publications'][number],
    'destination' | 'status' | 'accountId'
  >[]
  destination: string
  accountId?: string
}): boolean =>
  props.publications.some(
    (publication) =>
      publication.status === 'published' &&
      publication.destination === props.destination &&
      (!props.accountId ||
        !publication.accountId ||
        publication.accountId === props.accountId),
  )

/** Every send planned in the project's posts (their front matter `schedule`). */
export async function readPostSchedules(props: {
  project: ActivityProject
}): Promise<{ sends: PostScheduledSend[] }> {
  await reconcileContent({ project: props.project })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const rows = database
    .prepare(`
    SELECT e.content_id AS content_id, f.value AS value FROM content_facets f
    JOIN content_entries e ON (e.project_id, e.checkout, e.path) = (f.project_id, f.checkout, f.path)
    WHERE f.project_id = ? AND f.checkout = ? AND f.kind = 'schedule' AND e.content_id IS NOT NULL
  `)
    .all(props.project.projectId, props.project.repositoryRoot) as {
    content_id: string
    value: string
  }[]
  return {
    sends: rows
      .map((row) => ({
        ...(JSON.parse(row.value) as ScheduledSend),
        contentId: row.content_id,
      }))
      .sort(
        (left, right) => Date.parse(left.scheduledAt) - Date.parse(right.scheduledAt),
      ),
  }
}

/** Rewrites one post's schedule. Returns whether anything changed. */
async function changeSchedule(props: {
  project: ActivityProject
  contentId: string
  change: (schedule: ScheduledSend[]) => ScheduledSend[]
}): Promise<{ changed: boolean }> {
  const { entry } = await loadContent({ project: props.project, id: props.contentId })
  const schedule = props.change(entry.metadata.schedule)
  if (JSON.stringify(schedule) === JSON.stringify(entry.metadata.schedule))
    return { changed: false }
  await mutateContent({
    project: props.project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token!,
      fields: { schedule },
    },
  })
  return { changed: true }
}

/** Removes the sends that are done (published) or no longer wanted. */
export async function removeScheduledSends(props: {
  project: ActivityProject
  contentId: string
  sends: { destination: string; scheduledAt: string }[]
}): Promise<{ changed: boolean }> {
  return changeSchedule({
    project: props.project,
    contentId: props.contentId,
    change: (schedule) =>
      schedule.filter((item) => !props.sends.some((send) => sameSend(item, send))),
  })
}

/** Adds sends to a post's schedule, keeping any it already lists. */
export async function addScheduledSends(props: {
  project: ActivityProject
  contentId: string
  sends: ScheduledSend[]
}): Promise<{ changed: boolean }> {
  return changeSchedule({
    project: props.project,
    contentId: props.contentId,
    change: (schedule) => [
      ...schedule,
      ...props.sends.filter((send) => !schedule.some((item) => sameSend(item, send))),
    ],
  })
}
