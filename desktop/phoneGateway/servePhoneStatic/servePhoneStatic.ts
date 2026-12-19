import { createReadStream, statSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import path from 'node:path'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
}

/** The page shell for `/` and any path that is not a built file; routes live in the hash. */
const PAGE = 'phone.html'

/**
 * Serves the built phone app from `desktop/.build/phone`. It holds no project
 * data, so it is served before pairing: the pairing page is part of it.
 */
export function servePhoneStatic(props: {
  directory: string
  pathname: string
  response: ServerResponse
}): void {
  const root = path.resolve(props.directory)
  const requested = decodeURIComponent(props.pathname).replace(/^\/+/, '')
  let file = path.resolve(root, requested || PAGE)
  if (!file.startsWith(root + path.sep)) file = path.join(root, PAGE)
  let info = statSync(file, { throwIfNoEntry: false })
  if (!info?.isFile()) {
    file = path.join(root, PAGE)
    info = statSync(file, { throwIfNoEntry: false })
  }
  if (!info?.isFile()) {
    props.response.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
    props.response.end('The phone app has not been built yet.')
    return
  }
  const name = path.basename(file)
  const hashed = file.includes(`${path.sep}assets${path.sep}`)
  props.response.writeHead(200, {
    'Content-Type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...(name === 'sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
  })
  createReadStream(file).pipe(props.response)
}
