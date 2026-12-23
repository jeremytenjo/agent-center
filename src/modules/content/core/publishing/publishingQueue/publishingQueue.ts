import { randomUUID } from 'node:crypto'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { loadContent, mutateContent } from '../../content/contentIndex/contentIndex'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'
import type { CredentialReader } from '../publishingCredentials/publishingCredentials'
import type {
  PublicationReceipt,
  PublishingAdapter,
  PublishingPayload,
} from '../publishingAdapters/publishingAdapters'

import { jobView, leaseMs, type Job } from './publishingJob/publishingJob'
import { createPublicationEdits } from './publicationEdits/publicationEdits'
import {
  maxAttempts,
  lateWindow,
  type PublishingQueueContext,
} from './publishingQueueContext/publishingQueueContext'
import { processPublishingJob } from './processPublishingJob/processPublishingJob'
import {
  submitPublishingJob,
  reconcilePublishingJob,
  verifyPublishingJob,
} from './publishingJobActions/publishingJobActions'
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

  function expire() {
    const current = now()
    database
      .prepare(`
      UPDATE publishing_jobs SET prepared = '[]' WHERE project_id = ? AND checkout = ?
        AND prepared != '[]' AND status IN ('published','draft','cancelled','missed')
    `)
      .run(...scope)
    database
      .prepare(`
      UPDATE publishing_attempts SET outcome = 'worker-interrupted', finished_at = ?
      WHERE finished_at IS NULL AND job_id IN (
        SELECT id FROM publishing_jobs WHERE project_id = ? AND checkout = ? AND lease_until <= ?
      )
    `)
      .run(current, ...scope, current)
    database
      .prepare(`
      UPDATE publishing_jobs SET
        status = CASE WHEN json_extract(receipts, '$[0].draft') = 1 THEN 'draft' ELSE 'published' END,
        diagnostic = 'A remote edit or deletion was interrupted. Check the destination, then try again: both actions are safe to repeat.',
        claim = NULL, lease_until = NULL
      WHERE project_id = ? AND checkout = ? AND status IN ('updating','removing') AND lease_until <= ?
    `)
      .run(...scope, current)
    database
      .prepare(`
      UPDATE publishing_jobs SET status = CASE
        WHEN status = 'publishing' THEN 'reconcile'
        WHEN status = 'preparing' AND attempts >= ? AND receipts != '[]' THEN 'partial'
        WHEN status = 'preparing' AND attempts >= ? THEN 'failed'
        WHEN status = 'preparing' THEN 'ready' ELSE status END,
        diagnostic = CASE WHEN status = 'publishing' THEN 'The worker stopped during a possible remote write. Verify the destination before proceeding.'
          WHEN status = 'preparing' THEN 'Preparation was interrupted.' ELSE diagnostic END,
        claim = NULL, lease_until = NULL
      WHERE project_id = ? AND checkout = ? AND lease_until <= ?
    `)
      .run(maxAttempts, maxAttempts, ...scope, current)
    database
      .prepare(`
      UPDATE publishing_jobs SET status = CASE WHEN receipts != '[]' THEN 'partial' ELSE 'missed' END,
        diagnostic = 'The approved 15-minute execution window elapsed. Review and authorize a new time.'
      WHERE project_id = ? AND checkout = ? AND status IN ('scheduled','ready') AND expires_at <= ?
    `)
      .run(...scope, current)
  }

  function claim() {
    return runTransaction({
      database,
      run: () => {
        expire()
        const claim = randomUUID()
        const row = database
          .prepare(`
        UPDATE publishing_jobs SET claim = ?, lease_until = ?,
          status = CASE WHEN status = 'recording' THEN status ELSE 'preparing' END,
          attempts = attempts + CASE WHEN status = 'recording' THEN 0 ELSE 1 END
        WHERE id = (SELECT id FROM publishing_jobs
          WHERE project_id = ? AND checkout = ? AND claim IS NULL AND due_at <= ?
            AND status IN ('ready','scheduled','recording') ORDER BY due_at LIMIT 1)
        RETURNING *
      `)
          .get(claim, now() + leaseMs, ...scope, now()) as Job | undefined
        if (row && row.status !== 'recording')
          database
            .prepare(
              'INSERT INTO publishing_attempts(job_id, number, started_at) VALUES (?, ?, ?)',
            )
            .run(row.id, row.attempts, now())
        return { row }
      },
    }).result
  }

  async function record(props: { row: Job }) {
    const receipts = JSON.parse(props.row.receipts) as PublicationReceipt[]
    const primary = receipts[0]
    const { entry } = await loadContent({ project, id: props.row.content_id })
    const publications = entry.metadata.publications
    const previous = publications.find((item) => item.id === props.row.id)
    const status = primary.draft ? 'draft' : 'published'
    if (!entry.token)
      contentError({ message: 'The repository content has no current revision token.' })
    if (
      previous?.verification !== primary.verification ||
      previous.fingerprint !== props.row.fingerprint ||
      previous.status !== status ||
      previous.url !== primary.url
    ) {
      await mutateContent({
        project,
        request: {
          action: 'update',
          id: entry.id,
          expected: entry.token,
          fields: {
            publications: [
              ...publications.filter((item) => item.id !== props.row.id),
              {
                id: props.row.id,
                destination: props.row.destination,
                accountId: props.row.account_id ?? undefined,
                status,
                publishedAt: primary.draft ? undefined : primary.at,
                url: primary.url,
                externalId: primary.id,
                fingerprint: props.row.fingerprint,
                payloadFingerprint: props.row.duplicate_key,
                verification: primary.verification,
                parts:
                  receipts.length > 1
                    ? receipts.map((receipt) => ({
                        externalId: receipt.id,
                        url: receipt.url,
                      }))
                    : undefined,
              },
            ],
          },
        },
      })
    }
    database
      .prepare(`
      UPDATE publishing_jobs SET status = ?, claim = NULL, lease_until = NULL, diagnostic = NULL
      WHERE id = ? AND claim = ? AND status = 'recording'
    `)
      .run(status, props.row.id, props.row.claim)
  }

  function cancel(props: { id: string }) {
    find(props)
    const updated = database
      .prepare(`
      UPDATE publishing_jobs SET status = 'cancelled', claim = NULL, lease_until = NULL
      WHERE id = ? AND receipts = '[]' AND status IN ('ready','scheduled','preparing','missed','failed')
    `)
      .run(props.id)
    if (!updated.changes)
      contentError({
        message:
          'This job may have submitted content or already has a publication record.',
      })
    return jobView({ row: find(props).row })
  }

  function recover(props: { id: string }) {
    const { row } = find(props)
    const payload = JSON.parse(row.payload) as PublishingPayload
    const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
    if (
      row.status === 'reconcile' &&
      receipts.length >= (row.account_id ? payload.text.length : 1)
    ) {
      database
        .prepare(
          "UPDATE publishing_jobs SET status = 'recording', due_at = ? WHERE id = ? AND status = 'reconcile'",
        )
        .run(now(), row.id)
    } else if (row.status === 'partial' && row.account_id) {
      database
        .prepare(`
        UPDATE publishing_jobs SET status = 'ready', due_at = ?, expires_at = ?
        WHERE id = ? AND status = 'partial'
      `)
        .run(now(), now() + lateWindow, row.id)
    } else
      contentError({
        message:
          'Only confirmed remote results or a known partial publication can be recovered.',
      })
    return jobView({ row: find(props).row })
  }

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
