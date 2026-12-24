import type { PublishingQueueContext } from '../../../publishingQueueContext/publishingQueueContext'
import type { Job } from '../../../publishingJob/publishingJob'
import {
  type PublishingAdapter,
  type PublishingPayload,
  type PublicationReceipt,
  PublishingFailure,
  type PreparedPublishingMedia,
} from '../../../../publishingAdapters/publishingAdapters'
import { leaseMs } from '../../../publishingJob/publishingJob'

type Media = { info: PublishingPayload['media'][number]; bytes: Buffer }

/**
 * Uploads each attachment the destination needs ahead of the post, renewing
 * the lease first and saving what is prepared so a retry reuses it.
 */
export async function preparePublishingMedia(props: {
  queue: PublishingQueueContext
  adapter: PublishingAdapter
  row: Job
  receipts: PublicationReceipt[]
  media: Media[]
  account: Parameters<NonNullable<PublishingAdapter['prepareMedia']>>[0]['account']
  token: string
}) {
  const { database, now } = props.queue
  const { adapter, row, receipts, media, account, token } = props
  const prepared = (JSON.parse(row.prepared) as PreparedPublishingMedia[]).filter(
    (item) => item.expiresAt > now() + 30_000,
  )
  const prepareMedia = adapter.prepareMedia
  if (prepareMedia && !receipts.length)
    await media.reduce(async (prior, item) => {
      await prior
      if (prepared.some((asset) => asset.name === item.info.name)) return
      const renewed = database
        .prepare(`
      UPDATE publishing_jobs SET lease_until = ? WHERE id = ? AND claim = ? AND status = 'preparing' AND lease_until > ?
    `)
        .run(now() + leaseMs, row.id, row.claim, now())
      if (!renewed.changes)
        throw new PublishingFailure(
          'rejected',
          'Media preparation was cancelled or interrupted.',
        )
      const result = await prepareMedia({
        media: item,
        account,
        token,
        signal: AbortSignal.timeout(180_000),
      })
      prepared.push(result.prepared)
      const saved = database
        .prepare(`
      UPDATE publishing_jobs SET prepared = ? WHERE id = ? AND claim = ? AND status = 'preparing'
    `)
        .run(JSON.stringify(prepared), row.id, row.claim)
      if (!saved.changes)
        throw new PublishingFailure(
          'rejected',
          'Media preparation was cancelled or interrupted.',
        )
    }, Promise.resolve())
  return { prepared }
}
