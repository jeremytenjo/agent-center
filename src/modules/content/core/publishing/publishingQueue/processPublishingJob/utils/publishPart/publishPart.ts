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
import {
  publishingMediaBytes,
  publishingEditorialRevision,
} from '../../../../publishingPreview/publishingPreview'
import { loadContent } from '../../../../../content/contentIndex/contentIndex'

type PublishArgs = Parameters<NonNullable<PublishingAdapter['publish']>>[0]

/**
 * Publishes the next part once the content, media, execution window, claim and
 * account all still hold. `state.sending` is true while the remote outcome is unknown.
 */
export async function publishPart(props: {
  queue: PublishingQueueContext
  adapter: PublishingAdapter
  row: Job
  payload: PublishingPayload
  receipts: PublicationReceipt[]
  entryToken: string | undefined
  account: PublishArgs['account']
  token: string
  media: PublishArgs['media']
  prepared: PreparedPublishingMedia[]
  state: { sending: boolean }
}) {
  const { database, now, project } = props.queue
  const { adapter, row, payload, receipts, account, token, media, prepared, state } =
    props
  const { entry } = await loadContent({ project, id: payload.contentId })
  if (
    publishingEditorialRevision({ entry }).revision !== payload.revision ||
    (entry.token !== props.entryToken &&
      payload.media.some(
        (item) =>
          publishingMediaBytes({ project, entryPath: entry.path, name: item.name })
            .fingerprint !== item.fingerprint,
      ))
  )
    throw new PublishingFailure(
      'rejected',
      'The approved content or selected media changed during preparation.',
    )
  if (now() >= row.expires_at)
    throw new PublishingFailure('rejected', 'The authorized execution window elapsed.')
  if (
    !database
      .prepare(`
    UPDATE publishing_jobs SET status = 'publishing', lease_until = ?
    WHERE id = ? AND claim = ? AND status = 'preparing' AND lease_until > ?
      AND EXISTS (SELECT 1 FROM publishing_accounts WHERE id = ? AND connected = 1)
  `)
      .run(now() + leaseMs, row.id, row.claim, now(), account.id).changes
  )
    throw new PublishingFailure(
      'rejected',
      'The worker no longer holds the job or the account disconnected.',
    )
  state.sending = true
  const { receipt } = await adapter.publish!({
    payload,
    account,
    token,
    part: receipts.length,
    previous: [...receipts],
    media,
    prepared,
  })
  receipts.push(receipt)
  const complete = receipts.length >= payload.text.length
  if (
    !database
      .prepare(`
    UPDATE publishing_jobs SET receipts = ?, status = ?, lease_until = ? WHERE id = ? AND claim = ?
  `)
      .run(
        JSON.stringify(receipts),
        complete ? 'recording' : 'preparing',
        now() + leaseMs,
        row.id,
        row.claim,
      ).changes
  )
    throw new PublishingFailure(
      'uncertain',
      'The remote response arrived after the worker lost its claim.',
    )
  state.sending = false
}
