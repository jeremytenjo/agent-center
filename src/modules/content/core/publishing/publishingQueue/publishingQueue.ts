import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'
import type { CredentialReader } from '../publishingCredentials/publishingCredentials'
import type {
  PublicationReceipt,
  PublishingAdapter,
} from '../publishingAdapters/publishingAdapters'
import { jobView, type Job } from './publishingJob/publishingJob'
import { createPublicationEdits } from './publicationEdits/publicationEdits'
import { type PublishingQueueContext } from './publishingQueueContext/publishingQueueContext'
import { processPublishingJob } from './processPublishingJob/processPublishingJob'
import {
  submitPublishingJob,
  reconcilePublishingJob,
  verifyPublishingJob,
} from './publishingJobActions/publishingJobActions'
import { claimPublishingJob } from './utils/claimPublishingJob/claimPublishingJob'
import { recordPublication } from './utils/recordPublication/recordPublication'
import {
  cancelPublishingJob,
  recoverPublishingJob,
} from './utils/publishingJobRecovery/publishingJobRecovery'
export type { PublishingStatus } from './publishingJob/publishingJob'

export function publishingQueue(props: {
  project: ActivityProject
  adapters: Map<string, PublishingAdapter>
  readCredential?: CredentialReader
  now?: () => number
}) {
  const project = props.project
  const adapters = props.adapters
  const now = props.now ?? Date.now
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  const accounts = publishingAccounts({ project, readCredential: props.readCredential })
  const scope = [project.projectId, project.repositoryRoot] as const

  function find(props: { id: string }) {
    const row = database
      .prepare(
        'SELECT * FROM publishing_jobs WHERE project_id = ? AND checkout = ? AND id = ?',
      )
      .get(...scope, props.id) as Job | undefined
    if (!row)
      contentError({ message: 'That publishing job is unavailable in this checkout.' })
    return { row }
  }

  function list(props: { contentId?: string } = {}) {
    const rows = database
      .prepare(`
      SELECT * FROM publishing_jobs WHERE project_id = ? AND checkout = ? AND (? IS NULL OR content_id = ?)
      ORDER BY CASE WHEN status IN ('scheduled','ready','preparing','publishing') THEN 0 ELSE 1 END,
        CASE WHEN status IN ('scheduled','ready','preparing','publishing') THEN due_at END,
        created_at DESC LIMIT 200
    `)
      .all(...scope, props.contentId ?? null, props.contentId ?? null) as Job[]
    return { jobs: rows.map((row) => jobView({ row }).job) }
  }

  const store = { database, scope, now }
  const claim = () => claimPublishingJob(store)
  const record = (props: { row: Job }) =>
    recordPublication({ project, database, row: props.row })
  const cancel = (props: { id: string }) =>
    cancelPublishingJob({ database, now, find, id: props.id })
  const recover = (props: { id: string }) =>
    recoverPublishingJob({ database, now, find, id: props.id })

  const queue: PublishingQueueContext = {
    project,
    adapters,
    database,
    accounts,
    now,
    scope,
    find,
    claim,
    record,
  }

  const { remove, update } = createPublicationEdits({
    project,
    adapters,
    database,
    accounts,
    now,
    find,
    record,
  })

  return {
    list,
    submit: (input: Parameters<typeof submitPublishingJob>[1]) =>
      submitPublishingJob(queue, input),
    process: () => processPublishingJob(queue),
    cancel,
    recover,
    reconcile: (input: { id: string; receipt: PublicationReceipt }) =>
      reconcilePublishingJob(queue, input),
    verify: (input: { id: string }) => verifyPublishingJob(queue, input),
    update,
    remove,
    details: (props: { id: string }) => jobView({ row: find(props).row, details: true }),
  }
}
