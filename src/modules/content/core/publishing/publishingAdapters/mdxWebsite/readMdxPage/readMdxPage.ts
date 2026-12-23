import { publishingTransport } from '../../publishingTransport/publishingTransport'

/** Reads a deployed page so `verify` can check it. */
export async function readMdxPage(
  transport: ReturnType<typeof publishingTransport>,
  url: string,
) {
  const { response } = await transport.request({
    url,
    headers: { Accept: 'text/html' },
    allowMissing: true,
  })
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (reader) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > 4 * 1024 * 1024) break
      chunks.push(chunk.value)
    }
  } finally {
    await reader?.cancel().catch(() => undefined)
  }
  return { status: response.status, html: Buffer.concat(chunks).toString('utf8') }
}

export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
