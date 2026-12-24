import { contentError } from '../../../../../content/contentRepository/utils/contentFiles'
import {
  PublishingFailure,
  type PublicationReceipt,
  type PublishingPayload,
} from '../../../../publishingAdapters/publishingAdapters'
import { jobView, leaseMs } from '../../../publishingJob/publishingJob'
import { lockPublication, unlockPublication } from '../editLocks/editLocks'
import { withdrawPublication } from '../withdrawPublication/withdrawPublication'
import type { PublicationEditsContext } from '../../publicationEdits'

/**
 * Deletes every part of a publication remotely, then marks it withdrawn.
 * A failed deletion keeps its progress, so deleting again continues with the rest.
 */
export async function removePublication(props: {
  edits: PublicationEditsContext
  id: string
}) {
  const { project, adapters, database, accounts, now, find } = props.edits
  const { row } = find({ id: props.id })
  const adapter = adapters.get(row.destination)
  if (!adapter?.remove || !row.account_id)
    contentError({ message: 'Remote deletion is unavailable for this publication.' })
  if (row.status !== 'removed') {
    if (!['published', 'draft'].includes(row.status))
      contentError({
        message: 'Only a published or remote draft publication can be deleted.',
      })
    const { claim } = lockPublication({ edits: props.edits, row, status: 'removing' })
    const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
    try {
      const { account, token } = await accounts.credentials({
        id: row.account_id,
        adapter,
        project,
      })
      const payload = JSON.parse(row.payload) as PublishingPayload
      // Replies first, so a thread never points at a deleted parent.
      await [...receipts.keys()].reverse().reduce(async (prior, index) => {
        await prior
        if (receipts[index].removedAt) return
        await adapter.remove!({ account, token, receipt: receipts[index], payload })
        receipts[index] = {
          ...receipts[index],
          removedAt: new Date(now()).toISOString(),
        }
        if (
          !database
            .prepare(
              'UPDATE publishing_jobs SET receipts = ?, lease_until = ? WHERE id = ? AND claim = ?',
            )
            .run(JSON.stringify(receipts), now() + leaseMs, row.id, claim).changes
        )
          throw new PublishingFailure(
            'uncertain',
            'The deletion lost its claim. Check the destination and try again.',
          )
      }, Promise.resolve())
    } catch (error) {
      const removed = receipts.filter((item) => item.removedAt).length
      unlockPublication({
        edits: props.edits,
        row: { ...row, receipts: JSON.stringify(receipts) },
        claim,
        diagnostic:
          (error instanceof PublishingFailure
            ? error.message
            : 'Remote deletion failed.') +
          (removed
            ? ` ${removed} of ${receipts.length} parts were deleted. Deleting again continues with the rest.`
            : ''),
      })
      throw error
    }
    database
      .prepare(`
      UPDATE publishing_jobs SET status = 'removed', claim = NULL, lease_until = NULL, diagnostic = NULL
      WHERE id = ? AND claim = ?
    `)
      .run(row.id, claim)
  }
  try {
    await withdrawPublication({ edits: props.edits, row: find({ id: props.id }).row })
  } catch {
    database
      .prepare('UPDATE publishing_jobs SET diagnostic = ? WHERE id = ?')
      .run(
        'The remote publication is deleted. Restore access to the Markdown and delete again to mark it withdrawn.',
        row.id,
      )
  }
  return jobView({ row: find({ id: props.id }).row })
}
