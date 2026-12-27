import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname } from 'node:path'

const previewMediaTypes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
}

export function previewContentType(name: string): string | undefined {
  return previewMediaTypes[extname(name).toLowerCase()]
}

/**
 * Streams an attachment file with HTTP byte-range support so `<video>` tags
 * can load metadata, play, and seek in both Chromium and WebKit.
 */
export function serveAttachmentFile(props: {
  request: IncomingMessage
  response: ServerResponse
  path: string
  size: number
  name: string
  preview: boolean
  sandbox?: boolean
}): void {
  const { request, response, path, size, name, preview, sandbox } = props
  const contentType = preview ? previewContentType(name) : undefined
  const disposition = `${contentType ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`
  const baseHeaders: Record<string, string | number> = {
    'Content-Type': contentType ?? 'application/octet-stream',
    'Content-Disposition': disposition,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    ...(sandbox ? { 'Content-Security-Policy': "sandbox; default-src 'none'" } : {}),
  }

  const range = request.headers.range
  if (range && size > 0) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    const suffix = match && !match[1] ? Number(match[2]) : undefined
    const start =
      suffix !== undefined ? Math.max(0, size - suffix) : Number(match?.[1] || 0)
    const end =
      suffix !== undefined ? size - 1 : Math.min(size - 1, Number(match?.[2] || size - 1))
    if (!match || start > end || start >= size || (!match[1] && !match[2])) {
      response
        .writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${size}` })
        .end()
      return
    }
    response.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1,
    })
    createReadStream(path, { start, end }).pipe(response)
    return
  }

  response.writeHead(200, {
    ...baseHeaders,
    'Content-Length': size,
  })
  createReadStream(path).pipe(response)
}
