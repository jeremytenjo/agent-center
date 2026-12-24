import type { PublishingQueueContext } from '../../../publishingQueueContext/publishingQueueContext'
import type { Job } from '../../../publishingJob/publishingJob'
import {
  type PublishingAdapter,
  type PublishingPayload,
  PublishingFailure,
} from '../../../../publishingAdapters/publishingAdapters'
import {
  publishingPreview,
  publishingMediaBytes,
} from '../../../../publishingPreview/publishingPreview'

/**
 * Prepares the payload again and refuses it unless it still matches the
 * approved fingerprint, then reads the attachments the approval fingerprinted.
 */
export async function checkApprovedPayload(props: {
  queue: PublishingQueueContext
  adapter: PublishingAdapter
  row: Job
  accountId: string
  payload: PublishingPayload
}) {
  const { adapter, row, payload } = props
  const { project } = props.queue
  const { preview } = await publishingPreview({
    project,
    adapter,
    executing: true,
    selection: {
      contentId: payload.contentId,
      destination: payload.destination,
      accountId: props.accountId,
      options: payload.options,
      media: payload.media.map((asset) => asset.name),
      // Payloads approved before destinations formatted text stored the
      // Markdown segments as their text.
      segments: payload.segments ?? (payload.text.length > 1 ? payload.text : undefined),
      scheduledAt: payload.scheduledAt,
      timeZone: payload.timeZone,
    },
  })
  if (preview.errors.length || preview.fingerprint !== row.fingerprint)
    throw new PublishingFailure(
      'rejected',
      'Content, selected media, evidence or account changed. Review the entry and prepare a new approval.',
    )
  const media = payload.media.map((info) => {
    const { bytes, fingerprint } = publishingMediaBytes({
      project,
      entryPath: preview.entryPath,
      name: info.name,
    })
    if (fingerprint !== info.fingerprint)
      throw new PublishingFailure(
        'rejected',
        'A selected attachment changed after approval.',
      )
    return { info, bytes }
  })
  return { preview, media }
}
