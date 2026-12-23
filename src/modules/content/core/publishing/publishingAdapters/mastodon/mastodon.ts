import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import {
  PublishingFailure,
  type PublishingAccount,
  type PublishingAdapter,
  type PublishingMediaInput,
} from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { formatPlainTextThread } from '../../formatPlainTextThread/formatPlainTextThread'

const capabilities = [
  'text',
  'images',
  'video',
  'multiple-media',
  'threads',
  'immediate',
  'verification',
  'update',
  'delete',
  'url',
  'identity',
  'rate-limits',
] as const
/** Mastodon's default limit; servers may allow more but never less. */
export const MASTODON_MAX_LENGTH = 500
const statusId = /^\d{1,24}$/
const hostname = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const visibilities = ['public', 'unlisted', 'private'] as const
const imageType = /\.(jpe?g|png|gif|webp|avif)$/i
const videoType = /\.(mp4|webm|mov)$/i
const status = z.object({
  id: z.string().regex(statusId),
  url: z.url().nullable().optional(),
  uri: z.string(),
  account: z.object({ id: z.string() }),
  media_attachments: z.array(z.object({ id: z.string() })).default([]),
})

/**
 * Mastodon counts every link as 23 characters and a mention by its local
 * part only, like the server's own counter.
 */
export function mastodonTextLength(props: { text: string }): { length: number } {
  const counted = props.text
    .replace(/https?:\/\/[^\s<>]+/gi, 'x'.repeat(23))
    .replace(/(^|[^\w])@(\w+)@[\w.-]+\w/g, '$1@$2')
  return { length: [...counted].length }
}

/**
 * The connection target is the server, given as `hachyderm.io`, a URL, or a
 * handle such as `@you@hachyderm.io`. A connected account's external ID is
 * `<server>/<account id>`, which also identifies the server on later calls.
 */
export function mastodonServer(props: { target?: string }): { server?: string } {
  const value = (props.target ?? '').trim().toLowerCase()
  const host = value
    .replace(/^https:\/\//, '')
    .replace(/^@?[\w.-]+@/, '')
    .split('/')[0]
  return { server: host && hostname.test(host) ? host : undefined }
}

function serverOf(props: { account: PublishingAccount }): { base: string } {
  const { server } = mastodonServer({ target: props.account.externalId })
  if (!server)
    throw new PublishingFailure(
      'auth',
      'Reconnect this Mastodon account to record its server.',
    )
  return { base: 'https://' + server }
}

function multipart(props: { media: PublishingMediaInput }) {
  const boundary = '----agent-center-' + randomBytes(12).toString('hex')
  const type = imageType.test(props.media.info.name)
    ? 'image/' +
      props.media.info.name.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg')
    : 'video/' +
      (/\.mov$/i.test(props.media.info.name)
        ? 'quicktime'
        : props.media.info.name.split('.').pop()!.toLowerCase())
  const safeName = props.media.info.name.replace(/["\r\n]/g, '_')
  const parts: Buffer[] = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    props.media.bytes,
    Buffer.from('\r\n'),
  ]
  if (props.media.info.alt)
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="description"\r\n\r\n${props.media.info.alt}\r\n`,
      ),
    )
  parts.push(Buffer.from(`--${boundary}--\r\n`))
  return {
    raw: {
      bytes: Buffer.concat(parts),
      contentType: 'multipart/form-data; boundary=' + boundary,
    },
  }
}

export function mastodonAdapter(
  props: { fetch?: typeof fetch; pollDelayMs?: number } = {},
): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  const uploadMedia = createMediaUploader({
    transport,
    pollDelay: props.pollDelayMs ?? 1000,
  })
  return {
    adapter: {
      contractVersion: 1,
      version: 1,
      id: 'mastodon',
      label: 'Mastodon',
      capabilities: [...capabilities],
      accountTarget: 'Mastodon server, for example hachyderm.io',
      accountTargetScope: 'any',
      options: [
        {
          id: 'visibility',
          label: 'Visibility (public, unlisted or private)',
          type: 'text',
        },
        { id: 'contentWarning', label: 'Content warning', type: 'text' },
      ],
      formatText: (formatProps) =>
        formatPlainTextThread({
          text: formatProps.text,
          platform: 'Mastodon',
          maxLength: MASTODON_MAX_LENGTH,
          measure: (value) => mastodonTextLength({ text: value }).length,
        }),
      validate: validateMastodon,
      connect: createMastodonConnect({ transport }),
      publish: createMastodonPublish({ transport, uploadMedia }),
      async verify(verifyProps) {
        if (!statusId.test(verifyProps.receipt.id ?? '')) return { verified: false }
        const { base } = serverOf({ account: verifyProps.account })
        const { response } = await transport.request({
          url: base + '/api/v1/statuses/' + verifyProps.receipt.id,
          token: verifyProps.token,
          allowMissing: true,
        })
        if (!response.ok) return { verified: false }
        const { data } = await transport.parse({ response, schema: status })
        return {
          verified:
            data.id === verifyProps.receipt.id &&
            verifyProps.account.externalId.endsWith('/' + data.account.id),
        }
      },
      update: createMastodonUpdate({ transport }),
      async remove(removeProps) {
        if (!statusId.test(removeProps.receipt.id ?? ''))
          throw new PublishingFailure(
            'rejected',
            'This publication has no Mastodon post identifier to delete.',
          )
        const { base } = serverOf({ account: removeProps.account })
        const { response } = await transport.request({
          url: base + '/api/v1/statuses/' + removeProps.receipt.id,
          token: removeProps.token,
          method: 'DELETE',
          mutation: true,
          allowMissing: true,
        })
        await response.body?.cancel().catch(() => undefined)
        return { removed: true }
      },
    },
  }
}

function createMediaUploader({
  transport,
  pollDelay,
}: {
  transport: ReturnType<typeof publishingTransport>
  pollDelay: number
}) {
  async function uploadMedia(uploadProps: {
    base: string
    token: string
    media: PublishingMediaInput
  }): Promise<string> {
    const { response } = await transport.request({
      url: uploadProps.base + '/api/v2/media',
      token: uploadProps.token,
      mutation: true,
      ...multipart({ media: uploadProps.media }),
    })
    const attachment = z.object({ id: z.string(), url: z.string().nullable() })
    const { data } = await transport.parse({
      response,
      schema: attachment,
      mutation: true,
    })
    // Large uploads are processed asynchronously; the post needs them ready.
    const waitUntilReady = async (attempt: number): Promise<boolean> => {
      if (attempt >= 30) return false
      await delay(pollDelay)
      const { response: polled } = await transport.request({
        url: uploadProps.base + '/api/v1/media/' + encodeURIComponent(data.id),
        token: uploadProps.token,
      })
      const { data: latest } = await transport.parse({
        response: polled,
        schema: attachment,
      })
      return latest.url !== null || waitUntilReady(attempt + 1)
    }
    if (data.url === null && !(await waitUntilReady(0)))
      throw new PublishingFailure('retryable', 'Mastodon is still processing the media.')
    return data.id
  }

  return uploadMedia
}

const validateMastodon: NonNullable<PublishingAdapter['validate']> = async (
  validateProps,
) => {
  const errors = validateProps.payload.text.flatMap((text, index) => {
    const { length } = mastodonTextLength({ text })
    return length > MASTODON_MAX_LENGTH
      ? [
          `Post ${index + 1} is ${length}/${MASTODON_MAX_LENGTH} characters. Edit that segment.`,
        ]
      : []
  })
  const visibility = validateProps.payload.options.visibility
  if (
    typeof visibility === 'string' &&
    visibility &&
    !visibilities.includes(visibility as (typeof visibilities)[number])
  )
    errors.push('Mastodon visibility must be public, unlisted or private.')
  const media = validateProps.payload.media
  const videos = media.filter((item) => videoType.test(item.name))
  if (media.length > 4) errors.push('Mastodon accepts at most four attachments.')
  if (videos.length && media.length > 1)
    errors.push('Attach one video on its own, or up to four images.')
  media.forEach((item) => {
    if (!imageType.test(item.name) && !videoType.test(item.name))
      errors.push(item.name + ' is not an image or video Mastodon accepts.')
    else if (item.size > (videoType.test(item.name) ? 99_000_000 : 16_000_000))
      errors.push(item.name + ' exceeds Mastodon’s default upload size.')
  })
  const warnings = [
    'Servers set their own limits and rules. Uploads above this server’s limits are rejected when the job runs.',
  ]
  if (media.length) warnings.push('Selected media attaches to the first post.')
  return { errors, warnings }
}

function createMastodonConnect({
  transport,
}: {
  transport: ReturnType<typeof publishingTransport>
}): NonNullable<PublishingAdapter['connect']> {
  return async (connectProps) => {
    const { server } = mastodonServer({ target: connectProps.target })
    if (!server)
      throw new PublishingFailure(
        'rejected',
        'Enter the Mastodon server name, for example hachyderm.io.',
      )
    const { response } = await transport.request({
      url: 'https://' + server + '/api/v1/accounts/verify_credentials',
      token: connectProps.token,
    })
    const { data } = await transport.parse({
      response,
      schema: z.object({
        id: z.string().regex(statusId),
        username: z.string().min(1).max(64),
        display_name: z.string().max(240).optional(),
      }),
    })
    return {
      identity: {
        externalId: server + '/' + data.id,
        displayName: data.display_name || '@' + data.username + '@' + server,
        username: data.username + '@' + server,
        permissions: [],
        capabilities: [...capabilities],
      },
    }
  }
}

function createMastodonPublish({
  transport,
  uploadMedia,
}: {
  transport: ReturnType<typeof publishingTransport>
  uploadMedia: ReturnType<typeof createMediaUploader>
}): NonNullable<PublishingAdapter['publish']> {
  return async (publishProps) => {
    const { base } = serverOf({ account: publishProps.account })
    const priorId = publishProps.previous.at(-1)?.id
    if (publishProps.part && !statusId.test(priorId ?? ''))
      throw new PublishingFailure(
        'rejected',
        'The previous thread post needs a valid Mastodon identifier.',
      )
    const mediaIds = publishProps.part
      ? []
      : await publishProps.media.reduce<Promise<string[]>>(
          async (ids, media) => [
            ...(await ids),
            await uploadMedia({ base, token: publishProps.token, media }),
          ],
          Promise.resolve([]),
        )
    const text = publishProps.payload.text[publishProps.part] ?? ''
    const visibility = publishProps.payload.options.visibility
    const warning = publishProps.payload.options.contentWarning
    const { response } = await transport.request({
      url: base + '/api/v1/statuses',
      token: publishProps.token,
      mutation: true,
      // A retried request with the same key never creates a second post.
      headers: {
        'Idempotency-Key': createHash('sha256')
          .update(
            JSON.stringify([
              publishProps.payload.contentId,
              publishProps.payload.revision,
              publishProps.part,
              text,
            ]),
          )
          .digest('hex'),
      },
      body: {
        status: text,
        ...(priorId ? { in_reply_to_id: priorId } : {}),
        ...(mediaIds.length ? { media_ids: mediaIds } : {}),
        ...(typeof visibility === 'string' && visibility ? { visibility } : {}),
        ...(typeof warning === 'string' && warning ? { spoiler_text: warning } : {}),
      },
    })
    const { data } = await transport.parse({
      response,
      schema: status,
      mutation: true,
    })
    return {
      receipt: {
        id: data.id,
        url: data.url ?? data.uri,
        at: new Date().toISOString(),
        verification: 'provider-confirmed',
      },
    }
  }
}

function createMastodonUpdate({
  transport,
}: {
  transport: ReturnType<typeof publishingTransport>
}): NonNullable<PublishingAdapter['update']> {
  return async (updateProps) => {
    if (!statusId.test(updateProps.receipt.id ?? ''))
      throw new PublishingFailure(
        'rejected',
        'This publication has no Mastodon post identifier to edit.',
      )
    if (
      JSON.stringify(updateProps.payload.media.map((item) => item.fingerprint)) !==
      JSON.stringify(updateProps.previous.media.map((item) => item.fingerprint))
    )
      throw new PublishingFailure(
        'rejected',
        'Edits here change Mastodon post text only. Keep the same media, or delete and publish again.',
      )
    const { base } = serverOf({ account: updateProps.account })
    const url = base + '/api/v1/statuses/' + updateProps.receipt.id
    // Editing without media IDs would drop the attachments, so keep the current ones.
    const { response: current } = await transport.request({
      url,
      token: updateProps.token,
    })
    const { data: existing } = await transport.parse({
      response: current,
      schema: status,
    })
    const warning = updateProps.payload.options.contentWarning
    const { response } = await transport.request({
      url,
      token: updateProps.token,
      method: 'PUT',
      mutation: true,
      body: {
        status: updateProps.payload.text[0] ?? '',
        media_ids: existing.media_attachments.map((item) => item.id),
        ...(typeof warning === 'string' ? { spoiler_text: warning } : {}),
      },
    })
    const { data } = await transport.parse({
      response,
      schema: status,
      mutation: true,
    })
    return {
      receipt: {
        ...updateProps.receipt,
        url: data.url ?? updateProps.receipt.url,
        at: new Date().toISOString(),
      },
    }
  }
}
