import { contentError } from '../../../../../content/contentRepository/utils/contentFiles'
import {
  PublishingFailure,
  type PublicationReceipt,
  type PublishingPayload,
} from '../../../../publishingAdapters/publishingAdapters'
import type { publishingPreview } from '../../../../publishingPreview/publishingPreview'
import { jobView, leaseMs } from '../../../publishingJob/publishingJob'
import { lockPublication, unlockPublication } from '../editLocks/editLocks'
import type { PublicationEditsContext } from '../../publicationEdits'

/** Replaces a single-part publication with an approved edit, then records it. */
export async function updatePublication(props: {
  edits: PublicationEditsContext
  id: string
  preview: Awaited<ReturnType<typeof publishingPreview>>['preview']
}) {
  const { project, adapters, database, accounts, now, find, record } = props.edits
  const { row } = find({ id: props.id })
  const adapter = adapters.get(row.destination)
  const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
  const { payload, fingerprint, duplicateKey } = props.preview
  if (!adapter?.update || !row.account_id)
    contentError({ message: 'Remote editing is unavailable for this publication.' })
  if (!['published', 'draft'].includes(row.status) || receipts.length !== 1)
    contentError({
      message: 'Only a single published or remote draft publication can be edited.',
    })
  if (
    payload.destination !== row.destination ||
    payload.accountId !== row.account_id ||
    payload.contentId !== row.content_id ||
    payload.scheduledAt ||
    payload.adapterVersion !== adapter.version
  )
    contentError({
      message:
        'An edit must use the same entry, destination and account, without a schedule.',
    })
  if (fingerprint === row.fingerprint)
    contentError({ message: 'The approved edit matches the published version.' })
  const { claim } = lockPublication({ edits: props.edits, row, status: 'updating' })
  try {
    const { account, token } = await accounts.credentials({
      id: row.account_id,
      adapter,
      project,
    })
    const { receipt } = await adapter.update({
      account,
      token,
      receipt: receipts[0],
      payload,
      previous: JSON.parse(row.payload) as PublishingPayload,
    })
    database
      .prepare(`
      UPDATE publishing_jobs SET payload = ?, fingerprint = ?, duplicate_key = ?, receipts = ?,
        status = 'recording', lease_until = ?, diagnostic = NULL
      WHERE id = ? AND claim = ?
    `)
      .run(
        JSON.stringify(payload),
        fingerprint,
        duplicateKey,
        JSON.stringify([receipt]),
        now() + leaseMs,
        row.id,
        claim,
      )
  } catch (error) {
    unlockPublication({
      edits: props.edits,
      row,
      claim,
      diagnostic:
        (error instanceof PublishingFailure ? error.message : 'Remote edit failed.') +
        ' The published version may or may not have changed. Check the destination; editing again is safe.',
    })
    throw error
  }
  try {
    await record({ row: find({ id: props.id }).row })
  } catch {
    database
      .prepare(`
      UPDATE publishing_jobs SET status = 'reconcile', diagnostic = 'The edit is live. Resolve Markdown access and retry recording.',
        claim = NULL, lease_until = NULL WHERE id = ? AND claim = ? AND status = 'recording'
    `)
      .run(row.id, claim)
  }
  return jobView({ row: find({ id: props.id }).row })
}
