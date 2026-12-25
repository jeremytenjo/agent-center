import { z } from 'zod'
import {
  PublishingFailure,
  type PublishingAccount,
  type PublishingAdapter,
} from '../publishingAdapters'
import { publishingTransport } from '../publishingTransport/publishingTransport'
import { rewriteMarkdownForDestination } from '../../rewriteMarkdownForDestination/rewriteMarkdownForDestination'
import { splitPostForLength } from '../../splitPostForLength/splitPostForLength'
import {
  discordAttachmentBody,
  discordMediaChange,
  validateDiscordMedia,
} from './utils/discordMedia/discordMedia'

const capabilities = [
  'text',
  'markdown',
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
/** Discord's limit for a message's `content`. */
export const DISCORD_MAX_LENGTH = 2000
const snowflake = /^\d{15,22}$/
const webhookPattern =
  /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d{1,2})?\/webhooks\/(\d{15,22})\/([\w-]{20,120})\/?$/
const webhook = z.object({
  id: z.string().regex(snowflake),
  name: z.string().max(200).nullable().optional(),
  guild_id: z.string().regex(snowflake).nullable().optional(),
  channel_id: z.string().regex(snowflake),
})
const message = z.object({
  id: z.string().regex(snowflake),
  channel_id: z.string().regex(snowflake),
})
// Posts never ping @everyone, @here, roles or users.
const allowedMentions = { parse: [] as string[] }

/**
 * A channel webhook URL is the whole credential: it names the webhook and the
 * channel it posts to. Returns the canonical API base, or nothing when the
 * value is not a Discord webhook URL.
 */
export function discordWebhook(props: { url: string }): { base?: string; id?: string } {
  const match = webhookPattern.exec(props.url.trim())
  if (!match) return {}
  return {
    base: `https://discord.com/api/v10/webhooks/${match[1]}/${match[2]}`,
    id: match[1],
  }
}

function webhookBase(props: { token: string }): { base: string; id: string } {
  const { base, id } = discordWebhook({ url: props.token })
  if (!base || !id)
    throw new PublishingFailure(
      'auth',
      'The saved Discord credential is not a channel webhook URL. Reconnect the channel.',
    )
  return { base, id }
}

/** The channel link recorded on the account, `https://discord.com/channels/<server>/<channel>`. */
function messageUrl(props: { account: PublishingAccount; id: string }) {
  return props.account.profileUrl?.startsWith('https://discord.com/channels/')
    ? props.account.profileUrl + '/' + props.id
    : undefined
}

export function discordAdapter(props: { fetch?: typeof fetch } = {}): {
  adapter: PublishingAdapter
} {
  const transport = publishingTransport(props)
  const messageRequest = async (requestProps: {
    token: string
    id?: string
    method: 'GET' | 'PATCH' | 'DELETE'
    body?: unknown
  }) => {
    if (!snowflake.test(requestProps.id ?? ''))
      throw new PublishingFailure(
        'rejected',
        'This publication has no Discord message identifier.',
      )
    const { base } = webhookBase({ token: requestProps.token })
    return transport.request({
      url: base + '/messages/' + requestProps.id,
      method: requestProps.method,
      body: requestProps.body,
      mutation: requestProps.method !== 'GET',
      allowMissing: requestProps.method !== 'PATCH',
    })
  }
  return {
    adapter: {
      contractVersion: 1,
      version: 1,
      id: 'discord',
      label: 'Discord',
      capabilities: [...capabilities],
      formatText: formatDiscordText,
      validate: validateDiscord,
      async connect(connectProps) {
        const { base, id } = webhookBase({ token: connectProps.token })
        const { response } = await transport.request({ url: base })
        const { data } = await transport.parse({ response, schema: webhook })
        if (data.id !== id)
          throw new PublishingFailure('auth', 'Discord returned a different webhook.')
        return {
          identity: {
            externalId: data.id,
            displayName: data.name?.trim() || 'Discord webhook',
            ...(data.guild_id
              ? {
                  profileUrl: `https://discord.com/channels/${data.guild_id}/${data.channel_id}`,
                }
              : {}),
            permissions: [],
            capabilities: [...capabilities],
          },
        }
      },
      async publish(publishProps) {
        const { base } = webhookBase({ token: publishProps.token })
        const content = publishProps.payload.text[publishProps.part] ?? ''
        // Attachments go on the first message; later parts of a split post are text.
        const media = publishProps.part === 0 ? publishProps.media : []
        const { response } = await transport.request({
          url: base + '?wait=true',
          mutation: true,
          ...(media.length
            ? discordAttachmentBody({ content, allowedMentions, media })
            : { body: { content, allowed_mentions: allowedMentions } }),
        })
        const { data } = await transport.parse({
          response,
          schema: message,
          mutation: true,
        })
        return {
          receipt: {
            id: data.id,
            url: messageUrl({ account: publishProps.account, id: data.id }),
            at: new Date().toISOString(),
            verification: 'provider-confirmed',
          },
        }
      },
      async verify(verifyProps) {
        if (!snowflake.test(verifyProps.receipt.id ?? '')) return { verified: false }
        const { response } = await messageRequest({
          token: verifyProps.token,
          id: verifyProps.receipt.id,
          method: 'GET',
        })
        if (!response.ok) return { verified: false }
        const { data } = await transport.parse({ response, schema: message })
        return { verified: data.id === verifyProps.receipt.id }
      },
      async update(updateProps) {
        const { error } = discordMediaChange(updateProps)
        if (error) throw new PublishingFailure('rejected', error)
        // Leaving out `attachments` keeps the message's current attachments.
        const { response } = await messageRequest({
          token: updateProps.token,
          id: updateProps.receipt.id,
          method: 'PATCH',
          body: {
            content: updateProps.payload.text[0] ?? '',
            allowed_mentions: allowedMentions,
          },
        })
        await transport.parse({ response, schema: message, mutation: true })
        return { receipt: { ...updateProps.receipt, at: new Date().toISOString() } }
      },
      async remove(removeProps) {
        const { response } = await messageRequest({
          token: removeProps.token,
          id: removeProps.receipt.id,
          method: 'DELETE',
        })
        await response.body?.cancel().catch(() => undefined)
        return { removed: true }
      },
    },
  }
}

/**
 * Discord renders Markdown but cannot reach repository images; selected media
 * is uploaded as attachments instead. Each saved
 * segment stays its own message, split further when it passes 2,000 characters.
 */
function formatDiscordText(props: { text: string[] }) {
  const warnings: string[] = []
  const text = props.text.flatMap((segment, index) => {
    const rewritten = rewriteMarkdownForDestination({
      text: [segment],
      platform: 'Discord',
      taskListSymbols: true,
    })
    warnings.push(...rewritten.warnings)
    const { parts } = splitPostForLength({
      text: rewritten.text[0] ?? '',
      maxLength: DISCORD_MAX_LENGTH,
      measure: (value) => value.length,
    })
    if (parts.length > 1)
      warnings.push(
        `Message ${index + 1} was split into ${parts.length} messages to fit Discord's ${DISCORD_MAX_LENGTH}-character limit.`,
      )
    return parts
  })
  return { text, warnings: [...new Set(warnings)] }
}

const validateDiscord: NonNullable<PublishingAdapter['validate']> = async (
  validateProps,
) => {
  const { text, media } = validateProps.payload
  const errors = text.flatMap((part, index) =>
    !part.trim()
      ? [`Message ${index + 1} is empty.`]
      : part.length > DISCORD_MAX_LENGTH
        ? [
            `Message ${index + 1} is ${part.length}/${DISCORD_MAX_LENGTH} characters. Edit that segment.`,
          ]
        : [],
  )
  const checked = validateDiscordMedia({ media, parts: text.length })
  errors.push(...checked.errors)
  const warnings = [
    'Posts to the connected channel as its webhook. @everyone, role and user mentions do not ping anyone.',
  ]
  if (text.length > 1) warnings.push(`Sends ${text.length} messages in order.`)
  warnings.push(...checked.warnings)
  return { errors, warnings }
}
