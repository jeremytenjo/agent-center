import { type PublishingQueueContext } from '../publishingQueueContext/publishingQueueContext'
import { jobView } from '../publishingJob/publishingJob'
import {
  type PublishingPayload,
  type PublicationReceipt,
  PublishingFailure,
} from '../../publishingAdapters/publishingAdapters'
import { checkApprovedPayload } from './utils/checkApprovedPayload/checkApprovedPayload'
import { preparePublishingMedia } from './utils/preparePublishingMedia/preparePublishingMedia'
import { publishPart } from './utils/publishPart/publishPart'
import { failPublishingJob } from './utils/failPublishingJob/failPublishingJob'

export async function processPublishingJob(queue: PublishingQueueContext) {
  const { claim, record, database, find, adapters, accounts, now, project } = queue
  const { row } = claim()
  if (!row) return { processed: false }
  if (row.status === 'recording') {
    try {
      await record({ row })
    } catch {
      database
        .prepare(`
        UPDATE publishing_jobs SET diagnostic = 'Remote references are saved. Restore access to the Markdown or resolve its metadata and retry recording.',
          claim = NULL, lease_until = NULL, status = 'reconcile'
        WHERE id = ? AND claim = ?
      `)
        .run(row.id, row.claim)
    }
    return { processed: true, ...jobView({ row: find({ id: row.id }).row }) }
  }
  const payload = JSON.parse(row.payload) as PublishingPayload
  const receipts = JSON.parse(row.receipts) as PublicationReceipt[]
  const state = { sending: false }
  try {
    const adapter = adapters.get(row.destination)
    if (
      !adapter?.publish ||
      !row.account_id ||
      adapter.version !== payload.adapterVersion
    )
      throw new PublishingFailure(
        'rejected',
        'The approved adapter version or account is no longer available.',
      )
    const { account, token } = await accounts.credentials({
      id: row.account_id,
      adapter,
      project,
    })
    const { preview, media } = await checkApprovedPayload({
      queue,
      adapter,
      row,
      accountId: row.account_id,
      payload,
    })
    const { prepared } = await preparePublishingMedia({
      queue,
      adapter,
      row,
      receipts,
      media,
      account,
      token,
    })
    await payload.text.slice(receipts.length).reduce(async (prior) => {
      await prior
      await publishPart({
        queue,
        adapter,
        row,
        payload,
        receipts,
        entryToken: preview.entryToken,
        account,
        token,
        media,
        prepared,
        state,
      })
    }, Promise.resolve())
    database
      .prepare(`
      UPDATE publishing_attempts SET finished_at = ?, outcome = 'remote-confirmed' WHERE job_id = ? AND number = ?
    `)
      .run(now(), row.id, row.attempts)
    try {
      await record({ row: find({ id: row.id }).row })
    } catch {
      database
        .prepare(`
        UPDATE publishing_jobs SET status = 'reconcile', diagnostic = 'Remote references are saved. Resolve Markdown access and retry recording.',
          claim = NULL, lease_until = NULL WHERE id = ? AND claim = ? AND status = 'recording'
      `)
        .run(row.id, row.claim)
    }
  } catch (error) {
    failPublishingJob({
      queue,
      row,
      error,
      sending: state.sending,
      published: receipts.length,
    })
  }
  return { processed: true, ...jobView({ row: find({ id: row.id }).row }) }
}
