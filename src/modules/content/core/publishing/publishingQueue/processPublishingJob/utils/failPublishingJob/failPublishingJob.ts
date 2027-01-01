import {
  type PublishingQueueContext,
  maxAttempts,
} from '../../../publishingQueueContext/publishingQueueContext'
import type { Job } from '../../../publishingJob/publishingJob'
import { PublishingFailure } from '../../../../publishingAdapters/publishingAdapters'
import { runTransaction } from '../../../../../../../../core/database/runTransaction/runTransaction'

/**
 * Settles a job that threw: retry when the failure allows it, reconcile when a
 * send's outcome is unknown, otherwise partial or failed.
 */
export function failPublishingJob(props: {
  queue: PublishingQueueContext
  row: Job
  error: unknown
  sending: boolean
  published: number
}) {
  const { database, now } = props.queue
  const { row, error, sending } = props
  const failure = error instanceof PublishingFailure ? error : undefined
  const unknown = sending && (!failure || failure.kind === 'uncertain')
  const retryAt = Math.max(now() + 30_000 * row.attempts, failure?.retryAt ?? 0)
  const retry =
    !unknown &&
    failure?.kind === 'retryable' &&
    row.attempts < maxAttempts &&
    retryAt < row.expires_at
  const status = unknown
    ? 'reconcile'
    : retry
      ? 'ready'
      : props.published
        ? 'partial'
        : 'failed'
  const diagnostic =
    failure?.message ??
    (unknown
      ? 'The remote outcome is uncertain. Check the destination and reconcile.'
      : 'Preparation failed. Check the saved content, evidence, account and selected media.')
  runTransaction({
    database,
    run: () => {
      database
        .prepare(`
      UPDATE publishing_jobs SET status = ?, claim = NULL, lease_until = NULL, due_at = ?, diagnostic = ?
      WHERE id = ? AND claim = ?
    `)
        .run(status, retry ? retryAt : now(), diagnostic, row.id, row.claim)
      database
        .prepare(
          'UPDATE publishing_attempts SET finished_at = ?, outcome = ? WHERE job_id = ? AND number = ? AND finished_at IS NULL',
        )
        .run(now(), status, row.id, row.attempts)
    },
  })
  return { status, diagnostic }
}
