import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import type { ContentMetadata } from '../../../../../schemas/content.schema'
import { loadContent, mutateContent } from '../../content/contentIndex/contentIndex'
import { readPortfolioSchedule } from '../portfolioSchedule/portfolioSchedule'

/**
 * Jobs that will still send: the post counts as scheduled while one exists.
 * A recording job already has its receipt, so it is not pending.
 */
const pendingJobStatuses = ['scheduled', 'ready', 'preparing', 'publishing']

/** Statuses publishing owns. Draft, in review and archived stay with the person. */
const publishingStatuses = new Set<ContentMetadata['status']>([
  'approved',
  'scheduled',
  'published',
])

/** The editorial status a post's publications and pending jobs imply. */
export function publishingEditorialStatus(props: {
  status: ContentMetadata['status']
  publications: Pick<ContentMetadata['publications'][number], 'status'>[]
  pendingJobs: number
}): { status: ContentMetadata['status'] } {
  if (!publishingStatuses.has(props.status)) return { status: props.status }
  if (props.publications.some((item) => item.status === 'published'))
    return { status: 'published' }
  if (props.pendingJobs > 0) return { status: 'scheduled' }
  return { status: 'approved' }
}

/**
 * Confirming a publication or schedule in the desktop dialog approves the
 * post: a draft or a post in review becomes approved, so the status sync can
 * then show it as scheduled or published.
 */
export async function approveConfirmedPost(props: {
  project: ActivityProject
  contentId: string
}): Promise<{ approved: boolean }> {
  const { entry } = await loadContent({ project: props.project, id: props.contentId })
  if (!['draft', 'in-review'].includes(entry.metadata.status) || !entry.token)
    return { approved: false }
  await mutateContent({
    project: props.project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token,
      fields: { status: 'approved' },
    },
  })
  return { approved: true }
}

/** The content id of a publishing job in this checkout, when the job exists. */
export function publishingJobContentId(props: {
  project: ActivityProject
  jobId: string
}): { contentId?: string } {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const row = database
    .prepare(
      'SELECT content_id FROM publishing_jobs WHERE id = ? AND project_id = ? AND checkout = ?',
    )
    .get(props.jobId, props.project.projectId, props.project.repositoryRoot)
  return { contentId: row ? String(row.content_id) : undefined }
}

/**
 * Keeps a post's editorial status in step with its publishing: published once
 * a destination is live, scheduled while a job will still send, and approved
 * again when neither is true. Each post owns its own publishing status.
 */
export async function syncEditorialStatus(props: {
  project: ActivityProject
  contentId: string
}): Promise<{ status?: ContentMetadata['status'] }> {
  const { entry } = await loadContent({ project: props.project, id: props.contentId })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const pending = database
    .prepare(
      `SELECT count(*) AS n FROM publishing_jobs
      WHERE project_id = ? AND checkout = ? AND content_id = ?
      AND status IN (SELECT value FROM json_each(?))`,
    )
    .get(
      props.project.projectId,
      props.project.repositoryRoot,
      props.contentId,
      JSON.stringify(pendingJobStatuses),
    )
  // A scheduled portfolio publish runs through the post's agent, not the queue.
  const { items } = await readPortfolioSchedule({
    repositoryRoot: props.project.repositoryRoot,
  }).catch(() => ({ items: [] }))
  const portfolio = items.filter(
    (item) => item.contentId === props.contentId && item.status === 'scheduled',
  ).length
  const { status } = publishingEditorialStatus({
    status: entry.metadata.status,
    publications: entry.metadata.publications,
    pendingJobs: Number(pending?.n ?? 0) + portfolio,
  })
  if (status === entry.metadata.status || !entry.token) return { status }
  await mutateContent({
    project: props.project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token,
      fields: { status },
    },
  })
  return { status }
}
