import { useState } from 'react'
import type { KeyedMutator } from 'swr'
import type { PublishingRequest } from '../../../../../../schemas/publishing.schema'
import type { PublishingPayload } from '../../../../core/publishing/publishingAdapters/publishingAdapters'
import { scheduledPublicationTime } from '../utils/scheduledPublicationTime'
import {
  confirmPublishing,
  publishingApi,
  type PublicationPreview,
  type PublishingJob,
} from '../publishingApi'

export type PublishingJobDetail = {
  job: PublishingJob & { payload: PublishingPayload }
  current?: { title: string; body: string }
}

/** The publishing job's actions, each confirmed by the person before it runs. */
export function usePublishingJobActions(props: {
  job: PublishingJob | undefined
  detail: PublishingJobDetail | undefined
  mutateDetail: KeyedMutator<PublishingJobDetail>
  onChanged: () => Promise<unknown>
  onClose: () => void
}) {
  const { job } = props
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const [feedback, setFeedback] = useState('')

  async function run(operation: () => Promise<string | undefined>) {
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      const message = await operation()
      if (message) setFeedback(message)
      await Promise.all([props.onChanged(), props.mutateDetail()])
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  const action = (request: PublishingRequest) =>
    run(async () => {
      const { result } = await confirmPublishing({ request })
      if (result.cancelled) return undefined
      return result.verified === false
        ? 'The provider could not verify the recorded publication.'
        : 'Publishing action confirmed.'
    })

  const preview = async (selection: Record<string, unknown>) => {
    const { preview } = await publishingApi<{ preview: PublicationPreview }>({
      body: { operation: 'preview', selection },
    })
    if (preview.errors.length) throw new Error(preview.errors.join(' '))
    return { preview }
  }

  const reschedule = (schedule: { local: string; timeZone: string }) =>
    run(async () => {
      const source = props.detail?.job.payload
      if (!job || !source?.accountId) return undefined
      const timing = scheduledPublicationTime(schedule)
      const selection = {
        projectId: job.projectId,
        contentId: job.contentId,
        destination: job.destination,
        accountId: source.accountId,
        media: source.media.map((item) => item.name),
        options: source.options,
        segments: source.text.length > 1 ? source.text : undefined,
        ...timing,
      }
      const { preview: next } = await preview(selection)
      if (next.payload.revision !== source.revision)
        throw new Error(
          'The saved content changed. Cancel the old job and review a new preview.',
        )
      const { result } = await confirmPublishing({
        request: {
          operation: 'reschedule',
          jobId: job.id,
          selection,
          fingerprint: next.fingerprint,
        },
      })
      if (result.cancelled) return undefined
      props.onClose()
      return 'The replacement schedule was authorized.'
    })

  const editLive = (publishDraft: boolean) =>
    run(async () => {
      const source = props.detail?.job.payload
      if (!job || !source?.accountId) return undefined
      const selection = {
        projectId: job.projectId,
        contentId: job.contentId,
        destination: job.destination,
        accountId: source.accountId,
        media: source.media.map((item) => item.name),
        options: publishDraft ? { ...source.options, draft: false } : source.options,
      }
      const { preview: next } = await preview(selection)
      const { result } = await confirmPublishing({
        request: {
          operation: 'update',
          jobId: job.id,
          selection,
          fingerprint: next.fingerprint,
        },
      })
      if (result.cancelled) return undefined
      return publishDraft
        ? 'The remote draft was published.'
        : 'The live publication was updated.'
    })

  return { working, failure, feedback, action, reschedule, editLive }
}
