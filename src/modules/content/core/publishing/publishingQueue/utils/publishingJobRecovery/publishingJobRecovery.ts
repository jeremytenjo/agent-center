import type { DatabaseSync } from 'node:sqlite'
import { contentError } from '../../../../content/contentRepository/utils/contentFiles'
import type {
  PublicationReceipt,
  PublishingPayload,
} from '../../../publishingAdapters/publishingAdapters'
import { jobView, type Job } from '../../publishingJob/publishingJob'
import { lateWindow } from '../../publishingQueueContext/publishingQueueContext'

type JobStore = {
  database: DatabaseSync
  now: () => number
  find: (props: { id: string }) => { row: Job }
}

/** Cancels a job that has not submitted anything. */
export function cancelPublishingJob(props: JobStore & { id: string }) {
  const { database, find } = props
  find({ id: props.id })
  const updated = database
    .prepare(`
    UPDATE publishing_jobs SET status = 'cancelled', claim = NULL, lease_until = NULL
    WHERE id = ? AND receipts = '[]' AND status IN ('ready','scheduled','preparing','missed','failed')
  `)
    .run(props.id)
  if (!updated.changes)
    contentError({
      message: 'This job may have submitted content or already has a publication record.',
    })
  return jobView({ row: find({ id: props.id }).row })
}

/** Records confirmed remote results again, or resumes a known partial publication. */
export function recoverPublishingJob(props: JobStore & { id: string }) {
  const { database, find, now } = props
  const { row } = find({ id: props.id })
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
  return jobView({ row: find({ id: props.id }).row })
}
