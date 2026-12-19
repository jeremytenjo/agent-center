import PostalMime from 'postal-mime'

const normalizeCid = (raw: string): string => raw.trim().replace(/^<|>$/g, '')

const bytesToBase64 = (content: string | ArrayBuffer | Uint8Array): string => {
  const bytes =
    typeof content === 'string'
      ? new TextEncoder().encode(content)
      : content instanceof Uint8Array
        ? content
        : new Uint8Array(content)
  const chunkSize = 0x8000
  const chunks: string[] = []
  const count = Math.ceil(bytes.length / chunkSize)
  Array.from({ length: count }).forEach((_, index) => {
    const start = index * chunkSize
    const slice = bytes.subarray(start, start + chunkSize)
    chunks.push(String.fromCharCode(...slice))
  })
  return btoa(chunks.join(''))
}

/**
 * Parses a raw RFC 822 / MIME email string in the browser using postal-mime
 * and resolves inline cid: image attachments into data: URLs.
 */
export async function parseRawMime(props: { rawMime: string }): Promise<{
  html?: string
  text?: string
}> {
  const parsed = await PostalMime.parse(props.rawMime)
  const cidMap = new Map<string, string>()

  parsed.attachments.forEach((attachment) => {
    const mimeType = attachment.mimeType || 'application/octet-stream'
    const cid = attachment.contentId ? normalizeCid(attachment.contentId) : ''
    if (cid && mimeType.toLowerCase().startsWith('image/')) {
      const dataUrl = `data:${mimeType};base64,${bytesToBase64(attachment.content)}`
      cidMap.set(cid, dataUrl)
      cidMap.set(cid.toLowerCase(), dataUrl)
    }
  })

  const html = parsed.html
    ? parsed.html
        .replace(/cid:([^"'\s)]+)/gi, (match, cid: string) => {
          const dataUrl = cidMap.get(cid) ?? cidMap.get(cid.toLowerCase())
          return dataUrl ?? match
        })
        .trim()
    : undefined

  const text = parsed.text?.trim() || undefined

  return {
    ...(html ? { html } : {}),
    ...(text ? { text } : {}),
  }
}
