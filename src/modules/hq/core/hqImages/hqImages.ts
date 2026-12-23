import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { checkMediaBytes } from '../../../content/core/content/contentRepository/utils/contentMarkdown'
import { uniqueMediaName } from '../../../../utils/project/uniqueMediaName/uniqueMediaName'
import { hqPageIdSchema } from '../../../../schemas/hq.schema'
import { resolveHqDirectory } from '../hqDirectory/hqDirectory'
import { HQ_ASSETS_FOLDER } from '../migrateProjectNotes/migrateProjectNotes'

export const HQ_IMAGE_MAX_BYTES = 10 * 1024 * 1024
const IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp|avif)$/i

/** The Markdown path from a page to a file in `hq/assets/`. */
export function hqAssetSource(props: { pageId: string; name: string }): { src: string } {
  const depth = props.pageId.split('/').length - 1
  const prefix = depth === 0 ? './' : '../'.repeat(depth)
  return { src: `${prefix}${HQ_ASSETS_FOLDER}/${props.name}` }
}

/** Saves an image pasted into a page in `hq/assets/` and returns its Markdown path. */
export async function writeHqImage(props: {
  root: string
  pageId: string
  fileName: string
  bytes: Buffer
}): Promise<{ image: { src: string; file: string } }> {
  if (!hqPageIdSchema.safeParse(props.pageId).success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Name the page the image belongs to.',
    })
  const { name } = uniqueMediaName({ fileName: props.fileName })
  if (!IMAGE_EXTENSION.test(name))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'HQ accepts PNG, JPEG, GIF, WebP or AVIF images.',
    })
  if (props.bytes.length === 0 || props.bytes.length > HQ_IMAGE_MAX_BYTES)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'HQ images must be at most 10 MiB.',
    })
  try {
    checkMediaBytes({ name, bytes: props.bytes })
  } catch {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'The image content does not match its file type.',
    })
  }
  const hq = await resolveHqDirectory({ root: props.root })
  const directory = join(hq.absolute, HQ_ASSETS_FOLDER)
  await mkdir(directory, { recursive: true })
  // `wx` refuses to replace an existing image with the same name.
  await writeFile(join(directory, name), props.bytes, { flag: 'wx' })
  return {
    image: {
      src: hqAssetSource({ pageId: props.pageId, name }).src,
      file: `${hq.relative}/${HQ_ASSETS_FOLDER}/${name}`,
    },
  }
}
