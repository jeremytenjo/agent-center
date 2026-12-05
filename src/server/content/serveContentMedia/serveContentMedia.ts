import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { contentIdSchema, mediaNameSchema } from '../../../schemas/content.schema'
import { loadContent } from '../../../core/content/contentIndex/contentIndex'
import { resolveContentProjects } from '../../../core/content/resolveContentProjects/resolveContentProjects'
import { contentError } from '../../../core/content/contentRepository/utils/contentFiles'
import {
  checkMediaBytes,
  mediaLimit,
} from '../../../core/content/contentRepository/utils/contentMarkdown'

const mediaTypes: Record<string, string> = {
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf',
}

export async function serveContentMedia(props: {
  root: string
  url: URL
  request: IncomingMessage
  response: ServerResponse
}) {
  const id = contentIdSchema.safeParse(props.url.searchParams.get('id'))
  const name = mediaNameSchema.safeParse(props.url.searchParams.get('name'))
  if (!id.success || !name.success)
    contentError({ message: 'Select a valid content attachment.' })
  const { project } = await resolveContentProjects({
    root: props.root,
    projectId: props.url.searchParams.get('projectId') ?? undefined,
  })
  const { entry } = await loadContent({ project, id: id.data })
  const expected = props.url.searchParams.get('expected')
  if (expected && expected !== entry.token)
    contentError({ message: 'The content changed. Reload its media preview.' })
  const asset = entry.media.find((item) => item.name === name.data)
  const type = mediaTypes[extname(name.data).toLowerCase()]
  if (!type || !asset || asset.lfsPointer)
    contentError({
      message: 'Materialize this supported attachment before previewing it.',
    })
  const path = join(project.repositoryRoot, entry.path, name.data)
  if ((await realpath(path)) !== path)
    contentError({ message: 'Preview requires a regular colocated attachment.' })
  const before = await lstat(path)
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  try {
    const info = await file.stat()
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.ino !== before.ino ||
      info.dev !== before.dev ||
      info.size > mediaLimit ||
      (await realpath(path)) !== path
    )
      contentError({
        message: 'The preview requires a regular attachment within the media limit.',
      })
    const prefix = Buffer.alloc(32)
    const { bytesRead } = await file.read(prefix, 0, prefix.length, 0)
    checkMediaBytes({ name: name.data, bytes: prefix.subarray(0, bytesRead) })
    const range = props.request.headers.range
    const match = range && /^bytes=(\d*)-(\d*)$/.exec(range)
    const suffix = match && !match[1] ? Number(match[2]) : undefined
    const start =
      suffix !== undefined ? Math.max(0, info.size - suffix) : Number(match?.[1] || 0)
    const end =
      suffix !== undefined
        ? info.size - 1
        : Math.min(info.size - 1, Number(match?.[2] || info.size - 1))
    props.response.setHeader('Cache-Control', 'no-store')
    props.response.setHeader('X-Content-Type-Options', 'nosniff')
    props.response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    props.response.setHeader('Accept-Ranges', 'bytes')
    if (range && (!match || start > end || (!match[1] && !match[2]))) {
      props.response.writeHead(416, { 'Content-Range': 'bytes */' + info.size }).end()
      return
    }
    if (range)
      props.response.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`)
    props.response.setHeader('Content-Type', type)
    props.response.setHeader('Content-Length', end - start + 1)
    if (type === 'application/pdf')
      props.response.setHeader('Content-Disposition', 'attachment')
    props.response.writeHead(range ? 206 : 200)
    if (props.request.method === 'HEAD') props.response.end()
    else
      await pipeline(
        file.createReadStream({ start, end, autoClose: false }),
        props.response,
      ).catch(() => props.response.destroy())
  } finally {
    await file.close()
  }
}
