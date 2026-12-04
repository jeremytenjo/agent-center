import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readdir, realpath, type FileHandle } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { constants as zlibConstants, zstdDecompressSync } from 'node:zlib'
import { z } from 'zod'
import type { TranscriptSource } from '../adapterContract'
import { withinDirectory } from '../externalProjects/externalProjects'

const maxLine = 2 * 1024 * 1024
const maxCompressed = 32 * 1024 * 1024
const maxFiles = 20_000

export const transcriptCursorSchema = z.object({
  stamp: z.string(),
  rejectedRoot: z.string().optional(),
  path: z.string().optional(),
  workspace: z.string().optional(),
  checkoutRoot: z.string().optional(),
  partialTail: z.boolean().optional(),
  fingerprint: z.string(),
  marker: z.string(),
  offset: z.number().int().nonnegative(),
  discarding: z.boolean(),
  truncated: z.boolean(),
  identity: z.object({
    id: z.string().optional(),
    cwd: z.string().optional(),
    startedAt: z.string().optional(),
    provider: z.string().optional(),
    model: z.string().optional(),
    client: z.string().optional(),
    excluded: z.boolean().optional(),
    title: z.string().optional(),
    customTitle: z.boolean().optional(),
  }),
})
export type TranscriptCursor = z.infer<typeof transcriptCursorSchema>

export async function listTranscriptPaths(props: { source: TranscriptSource }) {
  const paths: string[] = []
  let visited = 0
  async function visit(props: {
    path: string
    base: string
    depth: number
    match: TranscriptSource['match']
  }): Promise<void> {
    if (props.depth < 1 || visited >= maxFiles) return
    const entries = await readdir(props.path, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return []
        throw error
      },
    )
    for (const entry of entries) {
      if (++visited > maxFiles) break
      const path = join(props.path, entry.name)
      if (entry.isDirectory())
        await visit({
          path,
          base: props.base,
          depth: props.depth - 1,
          match: props.match,
        })
      else if (
        entry.isFile() &&
        props.match({ relativePath: relative(props.base, path).replaceAll('\\', '/') })
      )
        paths.push(path)
    }
  }
  await visit({
    path: props.source.directory,
    base: props.source.directory,
    depth: props.source.depth,
    match: props.source.match,
  })
  return { paths, capped: visited >= maxFiles }
}

export async function openTranscript(props: { source: TranscriptSource; path: string }) {
  if (!isAbsolute(props.path) || props.path.length > 4096 || props.path.includes('\0'))
    return {}
  const { relativePath } = withinDirectory({
    directory: props.source.directory,
    path: props.path,
  })
  if (
    !relativePath ||
    !props.source.match({ relativePath }) ||
    relativePath.split('/').length > props.source.depth
  )
    return {}
  const [root, path] = await Promise.all([
    realpath(props.source.directory).catch(() => undefined),
    realpath(props.path).catch(() => undefined),
  ])
  if (!root || !path || path !== join(root, relativePath)) return {}
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  )
  try {
    const info = await handle.stat({ bigint: true })
    if (!info.isFile() || info.nlink !== 1n) {
      await handle.close()
      return {}
    }
    return {
      handle,
      path,
      size: Number(info.size),
      fingerprint: `${info.dev}:${info.ino}:${info.birthtimeNs}`,
      stamp: `${info.size}:${info.mtimeNs}:${info.ctimeNs}`,
    }
  } catch (error) {
    await handle.close()
    throw error
  }
}

async function bytes(props: { handle: FileHandle; offset: number; size: number }) {
  const result = Buffer.alloc(props.size)
  const { bytesRead } = await props.handle.read(result, 0, result.length, props.offset)
  return { buffer: result.subarray(0, bytesRead) }
}

function marker(props: { buffer: Buffer }) {
  return { hash: createHash('sha256').update(props.buffer).digest('hex') }
}

export async function transcriptReader(props: {
  handle: FileHandle
  size: number
  compression?: TranscriptSource['compression']
}) {
  if (
    props.compression &&
    (props.size > maxCompressed || typeof zstdDecompressSync !== 'function')
  ) {
    throw new Error(
      'Compressed transcript exceeds the supported size or needs a Node version with Zstandard support.',
    )
  }
  const expanded = props.compression
    ? zstdDecompressSync(
        (await bytes({ handle: props.handle, offset: 0, size: props.size })).buffer,
        {
          maxOutputLength: 128 * 1024 * 1024,
          finishFlush: zlibConstants.ZSTD_e_flush,
        },
      )
    : undefined
  const size = expanded?.length ?? props.size
  const read = async (request: { offset: number; size: number }) =>
    expanded
      ? { buffer: expanded.subarray(request.offset, request.offset + request.size) }
      : bytes({ handle: props.handle, offset: request.offset, size: request.size })
  return {
    size,
    boundary: async (request: { offset: number }) => {
      const length = Math.min(request.offset, 256)
      return marker(await read({ offset: request.offset - length, size: length }))
    },
    page: async (request: { offset: number; discarding: boolean }) => {
      const { buffer } = await read({
        offset: request.offset,
        size: Math.min(maxLine + 1, size - request.offset),
      })
      let offset = 0
      let discarding = request.discarding
      const lines: { value: unknown; ordinal: number; malformed?: boolean }[] = []
      while (offset < buffer.length && lines.length < 1024) {
        const end = buffer.indexOf(10, offset)
        if (end < 0) {
          if (buffer.length - offset > maxLine || (discarding && buffer.length)) {
            if (!discarding)
              lines.push({
                value: undefined,
                ordinal: request.offset + offset,
                malformed: true,
              })
            discarding = true
            offset = buffer.length
          }
          break
        }
        if (!discarding) {
          const line = buffer.toString('utf8', offset, end).trim()
          if (line) {
            try {
              lines.push({
                value: JSON.parse(line) as unknown,
                ordinal: request.offset + offset,
              })
            } catch {
              lines.push({
                value: undefined,
                ordinal: request.offset + offset,
                malformed: true,
              })
            }
          }
        }
        discarding = false
        offset = end + 1
      }
      return { lines, offset: request.offset + offset, discarding }
    },
  }
}
