import type { DatabaseSync } from 'node:sqlite'

type QueueStore = {
  database: DatabaseSync
  scope: readonly [string, string]
  now: () => number
}
import { randomUUID } from 'node:crypto'
import { runTransaction } from '../../../../../../../core/database/runTransaction/runTransaction'
import { leaseMs, type Job } from '../../publishingJob/publishingJob'
import { maxAttempts } from '../../publishingQueueContext/publishingQueueContext'

/**
 * Settles jobs whose lease or execution window ran out: interrupted sends go to
 * reconcile, interrupted preparation retries until its attempts are spent.
 */
export function expirePublishingJobs(props: QueueStore) {
  const { database, scope, now } = props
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

/** Claims the next due job with a lease, recording a new attempt unless it is only recording. */
export function claimPublishingJob(props: QueueStore) {
  const { database, scope, now } = props
  return runTransaction({
    database,
    run: () => {
      expirePublishingJobs(props)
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
