import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { PublishingFailure, type PublishingMediaInput } from '../../publishingAdapters'
import type { publishingTransport } from '../../publishingTransport/publishingTransport'

const endpoint = 'https://api.x.com/2/media'
const upload = z.object({
  data: z.object({
    id: z.string().regex(/^\d{1,24}$/),
    expires_after_secs: z
      .number()
      .int()
      .positive()
      .max(7 * 86400)
      .optional(),
    processing_info: z
      .object({
        state: z.enum(['pending', 'in_progress', 'succeeded', 'failed']),
        check_after_secs: z.number().nonnegative().max(3600).optional(),
      })
      .optional(),
  }),
})
const chunkBytes = 4_000_000
export const xVideoSize = 32_000_000

export async function prepareXMedia(props: {
  transport: ReturnType<typeof publishingTransport>
  token: string
  media: PublishingMediaInput
  signal: AbortSignal
}) {
  const { transport, token, media, signal } = props
  const video = /\.mp4$/i.test(media.info.name)
  const { response } = await transport.request({
    url: endpoint + (video ? '/upload/initialize' : '/upload'),
    token,
    signal,
    body: video
      ? {
          media_category: 'tweet_video',
          media_type: 'video/mp4',
          total_bytes: media.bytes.length,
        }
      : { media_category: 'tweet_image', media: media.bytes.toString('base64') },
  })
  const { data: initial } = await transport.parse({ response, schema: upload })
  const id = initial.data.id
  let data = initial.data
  if (video) {
    const chunks = Math.ceil(media.bytes.length / chunkBytes)
    await Array.from({ length: chunks }, (_, index) => index).reduce(
      async (prior, index) => {
        await prior
        const { response } = await transport.request({
          url: endpoint + '/upload/' + id + '/append',
          token,
          signal,
          body: {
            segment_index: index,
            media: media.bytes
              .subarray(index * chunkBytes, (index + 1) * chunkBytes)
              .toString('base64'),
          },
        })
        await response.body?.cancel().catch(() => undefined)
      },
      Promise.resolve(),
    )
    const { response } = await transport.request({
      url: endpoint + '/upload/' + id + '/finalize',
      token,
      signal,
      body: {},
    })
    data = (await transport.parse({ response, schema: upload })).data.data
  }

  async function ready(props: {
    current: z.infer<typeof upload>['data']
    attempt: number
  }): Promise<{ result: z.infer<typeof upload>['data'] }> {
    const processing = props.current.processing_info
    if (!processing || processing.state === 'succeeded') return { result: props.current }
    if (processing.state === 'failed')
      throw new PublishingFailure(
        'rejected',
        'X rejected the media during processing. Check its encoding or publish manually.',
      )
    const wait = Math.max(1, processing.check_after_secs ?? 3)
    if (props.attempt >= 8 || wait > 30)
      throw new PublishingFailure('retryable', 'X has not finished processing the media.')
    await delay(wait * 1000, undefined, { signal }).catch(() => {
      throw new PublishingFailure('retryable', 'X media processing timed out.')
    })
    const { response } = await transport.request({
      url: endpoint + '/upload?command=STATUS&media_id=' + id,
      token,
      signal,
    })
    const { data: status } = await transport.parse({ response, schema: upload })
    return ready({ current: status.data, attempt: props.attempt + 1 })
  }
  const { result } = await ready({ current: data, attempt: 0 })
  if (result.id !== id)
    throw new PublishingFailure(
      'retryable',
      'X returned a different media upload identifier.',
    )
  if (media.info.alt) {
    const { response } = await transport.request({
      url: endpoint + '/metadata',
      token,
      signal,
      body: { id, metadata: { alt_text: { text: media.info.alt } } },
    })
    await response.body?.cancel().catch(() => undefined)
  }
  return {
    prepared: {
      name: media.info.name,
      remoteId: id,
      expiresAt:
        Date.now() +
        (result.expires_after_secs ??
          data.expires_after_secs ??
          initial.data.expires_after_secs ??
          60) *
          1000,
    },
  }
}
