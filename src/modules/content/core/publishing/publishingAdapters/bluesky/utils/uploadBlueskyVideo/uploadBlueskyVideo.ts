import { z } from 'zod'
import { PublishingFailure, type PublishingMediaInput } from '../../../publishingAdapters'
import type { publishingTransport } from '../../../publishingTransport/publishingTransport'

const VIDEO_SERVICE = 'https://video.bsky.app'
const VIDEO_AUD = 'did:web:video.bsky.app'
const MAX_POLL_ATTEMPTS = 90
const DEFAULT_POLL_MS = 1_500

const serviceAuthSchema = z.object({ token: z.string().min(8) })
const blobSchema = z.record(z.string(), z.unknown())
const jobStatusFields = z.object({
  jobId: z.string().min(1).optional(),
  state: z.string().optional(),
  blob: blobSchema.optional(),
  error: z.string().optional(),
  message: z.string().optional(),
})
const jobStatusWrapper = z.union([
  z.object({ jobStatus: jobStatusFields }),
  jobStatusFields,
])

function videoContentType(props: { name: string }): { contentType: string } {
  const ext = props.name.split('.').pop()?.toLowerCase()
  if (ext === 'mov') return { contentType: 'video/quicktime' }
  if (ext === 'webm') return { contentType: 'video/webm' }
  return { contentType: 'video/mp4' }
}

function unwrapStatus(props: { parsed: z.output<typeof jobStatusWrapper> }) {
  return 'jobStatus' in props.parsed ? props.parsed.jobStatus : props.parsed
}

/**
 * Uploads one video to Bluesky's video service using an ATProto service auth
 * token from the user's PDS, then polls until the processed blob is ready.
 */
export async function uploadBlueskyVideo(props: {
  transport: ReturnType<typeof publishingTransport>
  server: string
  accessJwt: string
  did: string
  media: PublishingMediaInput
  pollMs?: number
}): Promise<{ blob: Record<string, unknown> }> {
  const { transport, server, accessJwt, did, media } = props
  const exp = Math.floor(Date.now() / 1000) + 30 * 60
  const authQuery = new URLSearchParams({
    aud: VIDEO_AUD,
    lxm: 'com.atproto.repo.uploadBlob',
    exp: String(exp),
  })
  const { response: authResponse } = await transport.request({
    url: `${server}/xrpc/com.atproto.server.getServiceAuth?${authQuery}`,
    token: accessJwt,
  })
  const { data: authData } = await transport.parse({
    response: authResponse,
    schema: serviceAuthSchema,
  })

  const uploadQuery = new URLSearchParams({ did, name: media.info.name })
  const { contentType } = videoContentType({ name: media.info.name })
  const { response: uploadResponse } = await transport.request({
    url: `${VIDEO_SERVICE}/xrpc/app.bsky.video.uploadVideo?${uploadQuery}`,
    token: authData.token,
    mutation: true,
    raw: { bytes: media.bytes, contentType },
  })
  const { data: uploadData } = await transport.parse({
    response: uploadResponse,
    schema: jobStatusWrapper,
    mutation: true,
  })
  const initial = unwrapStatus({ parsed: uploadData })
  if (initial.blob) return { blob: initial.blob }
  if (!initial.jobId)
    throw new PublishingFailure(
      'retryable',
      'Bluesky video upload did not return a job ID or processed blob.',
    )

  const pollMs = props.pollMs ?? DEFAULT_POLL_MS
  const poll = async (attempt: number): Promise<Record<string, unknown>> => {
    if (attempt >= MAX_POLL_ATTEMPTS)
      throw new PublishingFailure(
        'retryable',
        'Bluesky video processing timed out before finishing.',
      )
    if (attempt > 0 && pollMs > 0)
      await new Promise((resolve) => setTimeout(resolve, pollMs))
    const statusQuery = new URLSearchParams({ jobId: initial.jobId! })
    const { response } = await transport.request({
      url: `${VIDEO_SERVICE}/xrpc/app.bsky.video.getJobStatus?${statusQuery}`,
      token: authData.token,
    })
    const { data } = await transport.parse({
      response,
      schema: jobStatusWrapper,
    })
    const status = unwrapStatus({ parsed: data })
    if (status.blob) return status.blob
    if (status.state === 'JOB_STATE_FAILED')
      throw new PublishingFailure(
        'rejected',
        status.error || status.message || 'Bluesky rejected the uploaded video.',
      )
    return poll(attempt + 1)
  }

  return { blob: await poll(0) }
}
