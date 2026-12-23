import {
  type PublishingQueueContext,
  lateWindow,
} from '../publishingQueueContext/publishingQueueContext'
import { publishingPreview } from '../../publishingPreview/publishingPreview'
import type {
  PublicationReceipt,
  PublishingPayload,
} from '../../publishingAdapters/publishingAdapters'
import { randomUUID } from 'node:crypto'
import { runTransaction } from '../../../../../../core/database/runTransaction/runTransaction'
import { contentError } from '../../../content/contentRepository/utils/contentFiles'
import { jobView } from '../publishingJob/publishingJob'

export function submitPublishingJob(
  queue: PublishingQueueContext,
  props: {
    preview: Awaited<ReturnType<typeof publishingPreview>>['preview']
    receipt?: PublicationReceipt
    replaces?: string
  },
) {
  const { now, find, database, scope } = queue
  const { payload, fingerprint, duplicateKey } = props.preview
  const due = payload.scheduledAt ? Date.parse(payload.scheduledAt) : now()
  const id = randomUUID()
  const { result } = runTransaction({
    database,
    run: () => {
      if (props.replaces) {
        const { row } = find({ id: props.replaces })
        const prior = JSON.parse(row.payload) as PublishingPayload
        if (
          !payload.scheduledAt ||
          row.duplicate_key !== duplicateKey ||
          prior.revision !== payload.revision ||
          row.content_id !== payload.contentId ||
          row.account_id !== payload.accountId
        )
          contentError({
            message:
              'The earlier payload changed. Cancel the pending job and review a new preview in the editor.',
          })
        const cancelled = database
          .prepare(`
        UPDATE publishing_jobs SET status = 'cancelled', diagnostic = 'Replaced by a newly authorized schedule.'
        WHERE id = ? AND status IN ('scheduled','missed','ready') AND claim IS NULL AND receipts = '[]'
      `)
          .run(row.id)
        if (!cancelled.changes)
          contentError({
            message: 'This job is already active or finished and cannot be rescheduled.',
          })
      }
      const existing = database
        .prepare(
          "SELECT id, status FROM publishing_jobs WHERE duplicate_key = ? AND status NOT IN ('cancelled','removed')",
        )
        .get(duplicateKey)
      if (existing)
        contentError({
          message:
            'This payload already has a publication record or pending job. Inspect its history before trying again.',
        })
      database
        .prepare(`
      INSERT INTO publishing_jobs(id, project_id, checkout, content_id, feature_id, destination, account_id,
        fingerprint, duplicate_key, payload, status, created_at, due_at, expires_at, receipts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
        .run(
          id,
          ...scope,
          payload.contentId,
          payload.featureId ?? null,
          payload.destination,
          payload.accountId ?? null,
          fingerprint,
          duplicateKey,
          JSON.stringify(payload),
          props.receipt ? 'recording' : payload.scheduledAt ? 'scheduled' : 'ready',
          now(),
          due,
          due + lateWindow,
          JSON.stringify(props.receipt ? [props.receipt] : []),
        )
      return jobView({ row: find({ id }).row })
    },
  })
  return result
}

export function reconcilePublishingJob(
  queue: PublishingQueueContext,
  props: { id: string; receipt: PublicationReceipt },
) {
  const { find, database, now } = queue
  const { row } = find(props)
  const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
  const payload = JSON.parse(row.payload) as PublishingPayload
  if (
    row.status !== 'reconcile' ||
    !row.account_id ||
    receipts.length >= payload.text.length
  )
    contentError({
      message: 'This job is not awaiting confirmation of a remote result.',
    })
  if (
    receipts.some(
      (item) =>
        (item.id && item.id === props.receipt.id) ||
        (item.url && item.url === props.receipt.url),
    )
  )
    contentError({
      message: 'That publication reference was already recorded for another segment.',
    })
  receipts.push(props.receipt)
  const complete = receipts.length === payload.text.length
  const updated = database
    .prepare(`
    UPDATE publishing_jobs SET status = ?, receipts = ?, due_at = ?, diagnostic = ?
    WHERE id = ? AND status = 'reconcile' AND receipts = ?
  `)
    .run(
      complete ? 'recording' : 'partial',
      JSON.stringify(receipts),
      now(),
      complete
        ? null
        : 'Remote segment recorded. Review before continuing the remaining thread.',
      row.id,
      row.receipts,
    )
  if (!updated.changes)
    contentError({
      message: 'This job changed during reconciliation. Reload its details.',
    })
  return jobView({ row: find(props).row })
}

export async function verifyPublishingJob(
  queue: PublishingQueueContext,
  props: { id: string },
) {
  const { find, adapters, accounts, database, now, project } = queue
  const { row } = find(props)
  const adapter = adapters.get(row.destination)
  const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
  if (
    !adapter?.verify ||
    !row.account_id ||
    !['published', 'draft'].includes(row.status) ||
    !receipts.length
  )
    contentError({
      message: 'Independent verification is unavailable for this publication.',
    })
  const { account, token } = await accounts.credentials({
    id: row.account_id,
    project,
    adapter,
  })
  const payload = JSON.parse(row.payload) as PublishingPayload
  const checks = await Promise.all(
    receipts.map((receipt) => adapter.verify!({ account, token, receipt, payload })),
  )
  const verified = checks.every((item) => item.verified)
  if (verified && receipts.some((item) => item.verification !== 'verified'))
    database
      .prepare(`
      UPDATE publishing_jobs SET status = 'recording', receipts = ?, due_at = ?
      WHERE id = ? AND status = ? AND receipts = ?
    `)
      .run(
        JSON.stringify(receipts.map((item) => ({ ...item, verification: 'verified' }))),
        now(),
        row.id,
        row.status,
        row.receipts,
      )
  return { verified, ...jobView({ row: find(props).row }) }
}
