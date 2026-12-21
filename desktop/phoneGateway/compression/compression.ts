import type { IncomingHttpHeaders } from 'node:http'
import type { Transform } from 'node:stream'
import { constants, createBrotliCompress, createGzip } from 'node:zlib'

/** The encodings the gateway sends, best first. */
export type PhoneEncoding = 'br' | 'gzip'

/** File extensions of compressed copies the phone build writes beside each asset. */
export const encodedExtension: Record<PhoneEncoding, string> = { br: '.br', gzip: '.gz' }

/**
 * The best encoding the phone accepts. Phones reach the gateway over
 * Tailscale, often on a cellular link, where text compresses to a fraction.
 */
export function acceptedEncoding(
  header: string | string[] | undefined,
): PhoneEncoding | null {
  const accepted = new Map<string, number>()
  for (const part of String(header ?? '').split(',')) {
    const [name, ...parameters] = part.trim().toLowerCase().split(';')
    if (!name) continue
    const quality = parameters
      .map((parameter) => /^\s*q=([\d.]+)\s*$/.exec(parameter)?.[1])
      .find(Boolean)
    accepted.set(name, quality === undefined ? 1 : Number(quality))
  }
  for (const encoding of ['br', 'gzip'] as const)
    if ((accepted.get(encoding) ?? 0) > 0) return encoding
  return null
}

/**
 * Whether a proxied API answer is worth compressing on the way to the phone:
 * a JSON or text body the project server sent uncompressed. Event streams stay
 * as they are, because a compressor buffers what must arrive at once.
 */
export function compressibleAnswer(props: {
  statusCode: number | undefined
  headers: IncomingHttpHeaders
}): boolean {
  if (props.headers['content-encoding']) return false
  if (props.statusCode === 204 || props.statusCode === 304) return false
  const type = String(props.headers['content-type'] ?? '').toLowerCase()
  if (type.startsWith('text/event-stream')) return false
  return /^(application\/(json|[\w.+-]+\+json)|text\/(plain|html|markdown|css|csv))\b/.test(
    type,
  )
}

/** A fast streaming compressor for API answers: a few milliseconds for a large chat. */
export function createEncoder(encoding: PhoneEncoding): Transform {
  return encoding === 'br'
    ? createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
    : createGzip({ level: 6 })
}
