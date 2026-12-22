import { apiUrl } from '@agent-center/utils/api/api/api'

export type FeatureChatAttachment = { name: string; ref?: string }

export function parseFeatureChatAttachments(props: { text: string }): {
  attachments: FeatureChatAttachment[]
} {
  const attachments = Array.from(
    props.text.matchAll(/^Attached(?:\s+file)?\s*:?\s*(.+?)(?::\s+(.+))?$/gm),
  )
    .map((match) => {
      const name = match[1].trim()
      const ref = match[2]?.match(
        /(?:^|\/)\.agent-center\/attachments\/(message-[A-Za-z0-9]+\/\d+-[A-Za-z0-9._-]+)$/,
      )?.[1]
      return { name, ...(ref ? { ref } : {}) }
    })
    .filter((item) => Boolean(item.name))
  return { attachments }
}

export function featureChatAttachmentToken(props: {
  attachment: FeatureChatAttachment
}): string {
  return props.attachment.ref
    ? `ref:${encodeURIComponent(props.attachment.name)}:${encodeURIComponent(props.attachment.ref)}`
    : props.attachment.name
}

export function featureChatAttachmentUrl(props: { featureId: string; token: string }): {
  name: string
  url: string
} {
  if (props.token.startsWith('ref:')) {
    const parts = props.token.split(':')
    try {
      const name = decodeURIComponent(parts[1])
      const ref = decodeURIComponent(parts[2])
      return {
        name,
        url: apiUrl(
          `/api/features/${encodeURIComponent(props.featureId)}/attachments?ref=${encodeURIComponent(ref)}&name=${encodeURIComponent(name)}`,
        ),
      }
    } catch {
      /* Fall back to the legacy name lookup. */
    }
  }
  return {
    name: props.token,
    url: apiUrl(
      `/api/features/${encodeURIComponent(props.featureId)}/attachments?name=${encodeURIComponent(props.token)}`,
    ),
  }
}
