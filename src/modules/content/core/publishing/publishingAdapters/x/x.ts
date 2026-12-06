import { z } from 'zod'
import { PublishingFailure, type PublishingAdapter } from '../publishingAdapters'
import { prepareXMedia, xVideoSize } from './utils/prepareXMedia'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { formatPlainTextThread } from '../../formatPlainTextThread/formatPlainTextThread'

const endpoint = 'https://api.x.com/2'
const id = z.string().regex(/^\d{1,24}$/)
const post = z.object({
  data: z.object({ id, text: z.string().optional(), author_id: id.optional() }),
})
const capabilities = [
  'text',
  'images',
  'video',
  'multiple-media',
  'threads',
  'immediate',
  'verification',
  'delete',
  'url',
  'identity',
  'rate-limits',
] as const
const supportedImage = /\.(jpe?g|png|webp)$/i
const emoji =
  /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)/gu

export function xTextLength(props: { text: string }) {
  const text = props.text
    .normalize('NFC')
    .replace(
      /https?:\/\/[^\s<>]+/gi,
      (url) => 'x'.repeat(23) + (url.match(/[.,!?:;]+$/)?.[0] ?? ''),
    )
    .replace(emoji, '界')
  return {
    length: [...text].reduce((count, character) => {
      const point = character.codePointAt(0)!
      return (
        count +
        (point <= 4351 ||
        (point >= 8192 && point <= 8205) ||
        (point >= 8208 && point <= 8223) ||
        (point >= 8242 && point <= 8247)
          ? 1
          : 2)
      )
    }, 0),
  }
}

const X_MAX_LENGTH = 280

/** X shows Markdown literally and caps each post, so long posts become a thread. */
export function formatXText(props: { text: string[] }): {
  text: string[]
  warnings: string[]
} {
  return formatPlainTextThread({
    text: props.text,
    platform: 'X',
    maxLength: X_MAX_LENGTH,
    measure: (value) => xTextLength({ text: value }).length,
  })
}

export function xAdapter(props: { fetch?: typeof fetch } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  return {
    adapter: {
      contractVersion: 1,
      version: 2,
      id: 'x',
      label: 'X',
      oauth: {
        authorizationUrl: 'https://x.com/i/oauth2/authorize',
        tokenUrl: 'https://api.x.com/2/oauth2/token',
        scopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
        mediaScopes: ['media.write'],
      },
      capabilities: [...capabilities],
      manualUrl: 'https://x.com/compose/post',
      formatText: formatXText,
      async validate(props) {
        const warnings = [
          'X can reject posts based on account access or its text and reply rules. Length is an estimate using X weighting.',
        ]
        const errors = props.payload.text.flatMap((text, index) => {
          const { length } = xTextLength({ text })
          return length > X_MAX_LENGTH
            ? [
                `Post ${index + 1} is approximately ${length}/${X_MAX_LENGTH} weighted characters. Edit that segment.`,
              ]
            : []
        })
        if (props.account) {
          if (
            props.account.permissions.length &&
            !props.account.permissions.includes('tweet.write')
          )
            errors.push('Reconnect X with tweet.write permission.')
          if (
            props.payload.media.length &&
            props.account.permissions.length &&
            !props.account.permissions.includes('media.write')
          )
            errors.push('Reconnect X with media.write permission to attach media.')
          const videos = props.payload.media.filter((media) => /\.mp4$/i.test(media.name))
          if (
            videos.length &&
            (props.payload.media.length !== 1 || videos[0].size > xVideoSize)
          )
            errors.push(
              'Select one MP4 video up to 32 MB, without any other attachments.',
            )
          if (!videos.length && props.payload.media.length > 4)
            errors.push('Select at most four images for API publication.')
          props.payload.media
            .filter((media) => !/\.mp4$/i.test(media.name))
            .forEach((media) => {
              if (!supportedImage.test(media.name) || media.size > 5_000_000)
                errors.push(
                  media.name +
                    ' must be JPEG, PNG or WebP and at most 5 MB for API publication.',
                )
            })
          if (props.payload.media.length)
            warnings.push(
              'Selected media attaches to the first post. X checks media dimensions and encoding when it processes the upload.',
            )
        }
        return { errors, warnings }
      },
      async connect(props) {
        const { response } = await transport.request({
          url: endpoint + '/users/me',
          token: props.token,
        })
        const { data } = await transport.parse({
          response,
          schema: z.object({
            data: z.object({
              id,
              name: z.string().min(1).max(240),
              username: z.string().regex(/^\w{1,30}$/),
            }),
          }),
        })
        return {
          identity: {
            externalId: data.data.id,
            displayName: data.data.name,
            username: data.data.username,
            permissions: [],
            capabilities: [...capabilities],
          },
        }
      },
      async prepareMedia(props) {
        return prepareXMedia({
          transport,
          media: props.media,
          token: props.token,
          signal: props.signal,
        })
      },
      async publish(props) {
        const mediaIds = props.part
          ? []
          : props.payload.media.map((item) => {
              const asset = props.prepared?.find(
                (prepared) => prepared.name === item.name,
              )
              if (!asset || asset.expiresAt <= Date.now())
                throw new PublishingFailure(
                  'retryable',
                  'An approved X attachment needs to be prepared again.',
                )
              return asset.remoteId
            })
        const priorId = props.previous.at(-1)?.id
        if (props.part && !id.safeParse(priorId).success)
          throw new PublishingFailure(
            'rejected',
            'The previous thread post needs a valid X identifier.',
          )
        if (priorId && props.previous.at(-1)?.verification === 'user-confirmed') {
          const { response } = await transport.request({
            url:
              endpoint +
              '/tweets/' +
              priorId +
              '?tweet.fields=author_id,referenced_tweets',
            token: props.token,
          })
          const { data } = await transport.parse({
            response,
            schema: z.object({
              data: post.shape.data.extend({
                referenced_tweets: z.array(z.object({ id, type: z.string() })).optional(),
              }),
            }),
          })
          const expectedText = props.payload.text[props.part - 1]?.trim()
          const parentId = props.previous.at(-2)?.id
          if (
            data.data.id !== priorId ||
            data.data.author_id !== props.account.externalId ||
            !expectedText ||
            data.data.text?.trim() !== expectedText ||
            (parentId &&
              !data.data.referenced_tweets?.some(
                (reference) =>
                  reference.type === 'replied_to' && reference.id === parentId,
              ))
          )
            throw new PublishingFailure(
              'rejected',
              'X could not match the confirmed post to the approved thread. Finish this thread manually.',
            )
        }

        const { response } = await transport.request({
          url: endpoint + '/tweets',
          token: props.token,
          mutation: true,
          body: {
            text: props.payload.text[props.part],
            ...(priorId ? { reply: { in_reply_to_tweet_id: priorId } } : {}),
            ...(mediaIds.length ? { media: { media_ids: mediaIds } } : {}),
          },
        })
        const { data } = await transport.parse({ response, schema: post, mutation: true })
        return {
          receipt: {
            id: data.data.id,
            url: 'https://x.com/i/web/status/' + data.data.id,
            at: new Date().toISOString(),
            verification: 'provider-confirmed',
          },
        }
      },
      async verify(props) {
        if (!id.safeParse(props.receipt.id).success) return { verified: false }
        const { response } = await transport.request({
          url: endpoint + '/tweets/' + props.receipt.id + '?tweet.fields=author_id',
          token: props.token,
          allowMissing: true,
        })
        if (!response.ok) return { verified: false }
        const { data } = await transport.parse({ response, schema: post })
        return {
          verified:
            data.data.id === props.receipt.id &&
            data.data.author_id === props.account.externalId,
        }
      },
      async remove(props) {
        if (!id.safeParse(props.receipt.id).success)
          throw new PublishingFailure(
            'rejected',
            'This publication has no X post identifier to delete.',
          )
        const { response } = await transport.request({
          url: endpoint + '/tweets/' + props.receipt.id,
          token: props.token,
          method: 'DELETE',
          mutation: true,
          allowMissing: true,
        })
        if (response.status === 404) {
          await response.body?.cancel().catch(() => undefined)
          return { removed: true }
        }
        const { data } = await transport.parse({
          response,
          schema: z.object({ data: z.object({ deleted: z.boolean() }) }),
          mutation: true,
        })
        if (!data.data.deleted)
          throw new PublishingFailure('rejected', 'X did not delete the post.')
        return { removed: true }
      },
    },
  }
}
