import PostalMime from 'postal-mime'

export type GmailHeader = { name?: string; value?: string }

export type GmailPart = {
  mimeType?: string
  filename?: string
  headers?: GmailHeader[]
  body?: { data?: string; size?: number; attachmentId?: string }
  parts?: GmailPart[]
}

export type ParsedEmailAttachment = {
  filename: string
  mimeType: string
  size: number
}

const MAX_PLAIN_BODY_LENGTH = 64_000
const MAX_HTML_BODY_LENGTH = 512_000

const findHeader = (headers: GmailHeader[] | undefined, name: string): string =>
  headers?.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value ?? ''

const decodeBase64UrlToBuffer = (data: string): Buffer =>
  Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64')

const decodeBase64Url = (data: string): string =>
  decodeBase64UrlToBuffer(data).toString('utf8')

const toStandardBase64 = (data: string): string =>
  decodeBase64UrlToBuffer(data).toString('base64')

const stripHtml = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const normalizeCid = (raw: string): string => raw.trim().replace(/^<|>$/g, '')

const resolveCidImages = (props: {
  html: string
  cidMap: Map<string, string>
}): { html: string } => {
  if (props.cidMap.size === 0) return { html: props.html }
  const resolved = props.html.replace(/cid:([^"'\s)]+)/gi, (match, cid: string) => {
    const dataUrl = props.cidMap.get(cid) ?? props.cidMap.get(cid.toLowerCase())
    return dataUrl ?? match
  })
  return { html: resolved }
}

const uint8ToBase64 = (content: string | ArrayBuffer | Uint8Array): string => {
  if (typeof content === 'string') return Buffer.from(content, 'utf8').toString('base64')
  if (content instanceof Uint8Array) return Buffer.from(content).toString('base64')
  return Buffer.from(new Uint8Array(content)).toString('base64')
}

/**
 * Extracts plain-text body, HTML body (with inline cid: images resolved), and
 * attachment metadata from a Gmail API message payload or raw RFC 822 MIME data.
 */
export async function parseEmailPayload(props: {
  payload?: GmailPart
  raw?: string
}): Promise<{
  body: string
  html?: string
  attachments: ParsedEmailAttachment[]
}> {
  if (!props.payload && props.raw) {
    const rawBuffer = decodeBase64UrlToBuffer(props.raw)
    const parsed = await PostalMime.parse(rawBuffer)
    const cidMap = new Map<string, string>()
    const attachments: ParsedEmailAttachment[] = []

    parsed.attachments.forEach((attachment) => {
      const mimeType = attachment.mimeType || 'application/octet-stream'
      const cid = attachment.contentId ? normalizeCid(attachment.contentId) : ''
      if (cid && mimeType.toLowerCase().startsWith('image/')) {
        const dataUrl = `data:${mimeType};base64,${uint8ToBase64(attachment.content)}`
        cidMap.set(cid, dataUrl)
        cidMap.set(cid.toLowerCase(), dataUrl)
      }
      if (attachment.filename) {
        const size =
          typeof attachment.content === 'string'
            ? Buffer.byteLength(attachment.content, 'utf8')
            : attachment.content.byteLength
        attachments.push({
          filename: attachment.filename,
          mimeType,
          size,
        })
      }
    })

    const resolvedHtml = parsed.html
      ? resolveCidImages({ html: parsed.html, cidMap }).html.trim()
      : ''
    const plainText = parsed.text?.trim() || (resolvedHtml ? stripHtml(resolvedHtml) : '')

    return {
      body: plainText.slice(0, MAX_PLAIN_BODY_LENGTH),
      ...(resolvedHtml ? { html: resolvedHtml.slice(0, MAX_HTML_BODY_LENGTH) } : {}),
      attachments,
    }
  }

  const plainParts: string[] = []
  const htmlParts: string[] = []
  const attachments: ParsedEmailAttachment[] = []
  const cidMap = new Map<string, string>()

  const visit = (part: GmailPart | undefined): void => {
    if (!part) return
    const mimeType = part.mimeType ?? ''
    const contentId = normalizeCid(findHeader(part.headers, 'Content-ID'))

    if (contentId && part.body?.data && mimeType.toLowerCase().startsWith('image/')) {
      const dataUrl = `data:${mimeType};base64,${toStandardBase64(part.body.data)}`
      cidMap.set(contentId, dataUrl)
      cidMap.set(contentId.toLowerCase(), dataUrl)
    }

    if (part.filename) {
      attachments.push({
        filename: part.filename,
        mimeType: mimeType || 'application/octet-stream',
        size: part.body?.size ?? 0,
      })
    }

    if (part.body?.data) {
      const lowerMime = mimeType.toLowerCase()
      if (lowerMime === 'text/plain') {
        plainParts.push(decodeBase64Url(part.body.data))
      } else if (lowerMime === 'text/html') {
        htmlParts.push(decodeBase64Url(part.body.data))
      }
    }

    part.parts?.forEach(visit)
  }

  visit(props.payload)

  const combinedHtml = htmlParts.join('\n\n').trim()
  const resolvedHtml = combinedHtml
    ? resolveCidImages({ html: combinedHtml, cidMap }).html
    : ''
  const plainText = plainParts.length
    ? plainParts.join('\n\n').trim()
    : resolvedHtml
      ? stripHtml(resolvedHtml)
      : ''

  return {
    body: plainText.slice(0, MAX_PLAIN_BODY_LENGTH),
    ...(resolvedHtml ? { html: resolvedHtml.slice(0, MAX_HTML_BODY_LENGTH) } : {}),
    attachments,
  }
}

/**
 * Finds attachment `index` of a message, counted in the same order
 * `parseEmailPayload` lists attachments. Returns its bytes when the message
 * carries them inline, otherwise the Gmail `attachmentId` to fetch them with.
 */
export async function findEmailAttachment(props: {
  payload?: GmailPart
  raw?: string
  index: number
}): Promise<{
  attachment?: {
    filename: string
    mimeType: string
    data?: Buffer
    attachmentId?: string
  }
}> {
  if (!props.payload && props.raw) {
    const parsed = await PostalMime.parse(decodeBase64UrlToBuffer(props.raw))
    const match = parsed.attachments.filter((item) => item.filename)[props.index]
    if (!match) return {}
    const content = match.content
    return {
      attachment: {
        filename: match.filename ?? 'attachment',
        mimeType: match.mimeType || 'application/octet-stream',
        data:
          typeof content === 'string'
            ? Buffer.from(content, 'utf8')
            : Buffer.from(
                content instanceof Uint8Array ? content : new Uint8Array(content),
              ),
      },
    }
  }

  const parts: GmailPart[] = []
  const visit = (part: GmailPart | undefined): void => {
    if (!part) return
    if (part.filename) parts.push(part)
    part.parts?.forEach(visit)
  }
  visit(props.payload)
  const part = parts[props.index]
  if (!part?.filename) return {}
  return {
    attachment: {
      filename: part.filename,
      mimeType: part.mimeType || 'application/octet-stream',
      ...(part.body?.data ? { data: decodeBase64UrlToBuffer(part.body.data) } : {}),
      ...(part.body?.attachmentId ? { attachmentId: part.body.attachmentId } : {}),
    },
  }
}
