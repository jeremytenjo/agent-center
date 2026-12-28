import { projectDataDirectory } from '../../../core/storage/projectDataDirectory/projectDataDirectory'
import { randomUUID } from 'node:crypto'
import { constants as fsConstants, createWriteStream } from 'node:fs'
import { copyFile, mkdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'

import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'

const uploadIdPattern = /^[a-f0-9-]{36}$/

export const pendingAttachmentSchema = z.union([
  z
    .object({
      name: z.string().min(1).max(255),
      uploadId: z.string().regex(uploadIdPattern),
    })
    .strict(),
  z.object({ name: z.string().min(1).max(255), data: z.string() }).strict(),
])

export type PendingAttachment = z.infer<typeof pendingAttachmentSchema>

export function stagedAttachmentsDirectory(props: { root: string }): string {
  return join(projectDataDirectory({ root: props.root }), 'staged-attachments')
}

export function validateAttachmentName(name: string): void {
  if (!name || name.length > 255 || /[\r\n]/.test(name))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Invalid attachment.',
    })
}

/**
 * Streams a raw binary upload straight to a private staging file so large
 * attachments never base64-encode into memory, JSON, or the supervisor socket.
 */
export async function stageUploadedAttachment(props: {
  root: string
  name: string
  stream: Readable
}): Promise<{ uploadId: string; name: string }> {
  validateAttachmentName(props.name)
  const directory = stagedAttachmentsDirectory({ root: props.root })
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const uploadId = randomUUID()
  const path = join(directory, uploadId)
  try {
    await pipeline(props.stream, createWriteStream(path, { mode: 0o600, flags: 'wx' }))
    return { uploadId, name: props.name }
  } catch (error) {
    await rm(path, { force: true }).catch(() => undefined)
    throw error
  }
}

/** Moves a previously staged upload into its final attachment destination. */
export async function moveStagedAttachment(props: {
  root: string
  uploadId: string
  destination: string
}): Promise<void> {
  if (!uploadIdPattern.test(props.uploadId)) throw new Error('Invalid attachment.')
  const source = join(stagedAttachmentsDirectory({ root: props.root }), props.uploadId)
  try {
    await rename(source, props.destination)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT')
      throw new Error('Uploaded attachment was not found. Try sending again.')
    if (code !== 'EXDEV') throw error
    await copyFile(source, props.destination, fsConstants.COPYFILE_EXCL)
    await rm(source, { force: true }).catch(() => undefined)
  }
}

export function decodeInlineAttachment(props: {
  attachment: { name: string; data: string }
}): { name: string; data: Buffer } {
  const file = props.attachment
  if (
    !file.name ||
    file.name.length > 255 ||
    /[\r\n]/.test(file.name) ||
    file.data.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(file.data)
  )
    throw new Error('Invalid attachment.')
  const data = Buffer.from(file.data, 'base64')
  if (data.toString('base64') !== file.data) throw new Error('Invalid attachment.')
  return { name: file.name, data }
}

export function decodeAttachments(props: {
  attachments: { name: string; data: string }[]
}): {
  files: { name: string; data: Buffer }[]
} {
  return {
    files: props.attachments.map((attachment) => decodeInlineAttachment({ attachment })),
  }
}
