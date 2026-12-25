import { randomBytes } from 'node:crypto'

export type MultipartField =
  | { name: string; value: string; contentType?: string }
  | { name: string; filename: string; contentType: string; bytes: Buffer }

const mediaTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
}

/** The upload content type for a colocated media file, by its extension. */
export function mediaContentType(props: { name: string }): { contentType?: string } {
  const extension = /\.([a-z0-9]+)$/i.exec(props.name)?.[1]?.toLowerCase() ?? ''
  return { contentType: mediaTypes[extension] }
}

/** A filename that cannot break out of a `Content-Disposition` header. */
export function safeFilename(props: { name: string }): { filename: string } {
  return { filename: props.name.replace(/["\r\n]/g, '_') }
}

/**
 * A `multipart/form-data` body for the transport's `raw` upload, so a request
 * keeps the transport's error classification and upload timeout.
 */
export function multipartForm(props: { fields: MultipartField[] }): {
  raw: { bytes: Buffer; contentType: string }
} {
  const boundary = '----agent-center-' + randomBytes(12).toString('hex')
  const parts = props.fields.flatMap((field): Buffer[] => {
    const disposition =
      `--${boundary}\r\nContent-Disposition: form-data; name="${field.name}"` +
      ('filename' in field
        ? `; filename="${safeFilename({ name: field.filename }).filename}"`
        : '')
    const type = field.contentType ? `\r\nContent-Type: ${field.contentType}` : ''
    return [
      Buffer.from(disposition + type + '\r\n\r\n'),
      'bytes' in field ? field.bytes : Buffer.from(field.value),
      Buffer.from('\r\n'),
    ]
  })
  parts.push(Buffer.from(`--${boundary}--\r\n`))
  return {
    raw: {
      bytes: Buffer.concat(parts),
      contentType: 'multipart/form-data; boundary=' + boundary,
    },
  }
}
