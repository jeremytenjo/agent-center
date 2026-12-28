import { projectDataDirectory } from '../../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, join } from 'node:path'

const imageExtensions = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.avif',
  '.bmp',
])

/** A message carries at most this many attachments (`agentConversationMessageSchema`). */
const attachmentLimit = 5

/**
 * The image an `item/completed` notification reports, when Codex generated one
 * and saved it to disk.
 */
export function generatedImagePath(props: { item: unknown }): {
  path: string | null
} {
  const item = props.item as { type?: unknown; savedPath?: unknown } | null
  if (item?.type !== 'imageGeneration' || typeof item.savedPath !== 'string')
    return { path: null }
  return { path: isAbsolute(item.savedPath) ? item.savedPath : null }
}

/**
 * Copies images a turn generated into the conversation's attachment store, so
 * the agent's reply carries them like uploaded files and they survive Codex
 * cleaning up its own output. Missing or non-image files are skipped.
 */
export async function saveGeneratedImages(props: {
  root: string
  conversationId: string
  paths: string[]
}): Promise<{ attachments: { id: string; name: string }[] }> {
  const directory = join(
    projectDataDirectory({ root: props.root }),
    'conversation-attachments',
    props.conversationId,
  )
  const candidates = [...new Set(props.paths)].filter((path) =>
    imageExtensions.has(extname(path).toLowerCase()),
  )
  const saved = await Promise.all(
    candidates
      .slice(0, attachmentLimit)
      .map(async (path): Promise<{ id: string; name: string } | null> => {
        const info = await stat(path).catch(() => null)
        if (!info?.isFile()) return null
        await mkdir(directory, { recursive: true, mode: 0o700 })
        const id = randomUUID()
        await copyFile(path, join(directory, id))
        return { id, name: basename(path) }
      }),
  )
  return {
    attachments: saved.filter((attachment): attachment is { id: string; name: string } =>
      Boolean(attachment),
    ),
  }
}
