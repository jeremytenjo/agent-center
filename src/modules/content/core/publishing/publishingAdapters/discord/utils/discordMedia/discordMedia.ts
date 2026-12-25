import type {
  PublishingMedia,
  PublishingMediaInput,
  PublishingPayload,
} from '../../../publishingAdapters'
import {
  mediaContentType,
  multipartForm,
  safeFilename,
} from '../../../publishingTransport/multipartForm/multipartForm'

/** Discord's attachment limit for one message. */
export const DISCORD_MAX_ATTACHMENTS = 10
/**
 * Discord's default webhook upload limit per file, for servers without boosts.
 * Boosted servers allow more; this adapter keeps to the default.
 */
export const DISCORD_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
/** Image and video files Discord shows inline in the channel. */
const supported = /\.(png|jpe?g|gif|webp|mp4|mov|webm)$/i
// Discord's limit for an attachment's alt text.
const maxDescription = 1024

/** Errors and warnings for the media selected for a Discord post. */
export function validateDiscordMedia(props: {
  media: PublishingMedia[]
  parts: number
}): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  if (props.media.length > DISCORD_MAX_ATTACHMENTS)
    errors.push(
      `Discord accepts at most ${DISCORD_MAX_ATTACHMENTS} attachments per message.`,
    )
  props.media.forEach((item) => {
    if (!supported.test(item.name))
      errors.push(
        item.name +
          ' is not a file type Discord shows inline. Use PNG, JPEG, GIF, WebP, MP4, MOV or WebM.',
      )
    else if (item.size > DISCORD_MAX_ATTACHMENT_BYTES)
      errors.push(
        `${item.name} is over Discord's ${DISCORD_MAX_ATTACHMENT_BYTES / 1024 / 1024} MiB webhook upload limit.`,
      )
  })
  if (props.media.length && props.parts > 1)
    warnings.push('Selected media attaches to the first message only.')
  return { errors, warnings }
}

/**
 * Rejects an approved edit that changes the attachments. Discord can keep or
 * drop attachments on edit but this adapter only edits text, so a different
 * media set must be published again rather than silently lost.
 */
export function discordMediaChange(props: {
  payload: PublishingPayload
  previous: PublishingPayload
}): { error?: string } {
  const fingerprints = (payload: PublishingPayload) =>
    JSON.stringify(payload.media.map((item) => item.fingerprint))
  return fingerprints(props.payload) === fingerprints(props.previous)
    ? {}
    : {
        error:
          'Edits change Discord message text only. Keep the same media, or delete the message and republish to change attachments.',
      }
}

/**
 * The execute-webhook body for a message with attachments: `payload_json`
 * describes the message and each `files[n]` part is one file.
 */
export function discordAttachmentBody(props: {
  content: string
  allowedMentions: { parse: string[] }
  media: PublishingMediaInput[]
}) {
  const payload = {
    content: props.content,
    allowed_mentions: props.allowedMentions,
    attachments: props.media.map((item, id) => ({
      id,
      filename: safeFilename({ name: item.info.name }).filename,
      ...(item.info.alt ? { description: item.info.alt.slice(0, maxDescription) } : {}),
    })),
  }
  return multipartForm({
    fields: [
      {
        name: 'payload_json',
        value: JSON.stringify(payload),
        contentType: 'application/json',
      },
      ...props.media.map((item, index) => ({
        name: `files[${index}]`,
        filename: item.info.name,
        contentType:
          mediaContentType({ name: item.info.name }).contentType ??
          'application/octet-stream',
        bytes: item.bytes,
      })),
    ],
  })
}
