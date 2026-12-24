import { randomUUID } from 'node:crypto'
import { contentError } from '../../../../../content/contentRepository/utils/contentFiles'
import { leaseMs, type Job } from '../../../publishingJob/publishingJob'
import type { PublicationEditsContext } from '../../publicationEdits'

/** Claims a published job for a remote edit or deletion, refusing one that changed. */
export function lockPublication(props: {
  edits: PublicationEditsContext
  row: Job
  status: 'updating' | 'removing'
}) {
  const { database, now } = props.edits
  const claim = randomUUID()
  const locked = database
    .prepare(`
    UPDATE publishing_jobs SET status = ?, claim = ?, lease_until = ?
    WHERE id = ? AND status IN ('published','draft') AND claim IS NULL AND receipts = ?
  `)
    .run(props.status, claim, now() + leaseMs, props.row.id, props.row.receipts)
  if (!locked.changes)
    contentError({ message: 'This publication changed. Reload its details.' })
  return { claim }
}

/** Releases the claim, restoring the job's status with a diagnostic. */
export function unlockPublication(props: {
  edits: PublicationEditsContext
  row: Job
  claim: string
  diagnostic: string
}) {
  const { database } = props.edits
  database
    .prepare(`
    UPDATE publishing_jobs SET status = ?, claim = NULL, lease_until = NULL, diagnostic = ?
    WHERE id = ? AND claim = ?
  `)
    .run(props.row.status, props.diagnostic, props.row.id, props.claim)
}
