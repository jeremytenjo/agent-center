import type {
  MdxWebsiteRepository,
  File,
} from '../../../mdxWebsiteRepository/mdxWebsiteRepository'
import {
  type PublishingPayload,
  type PublishingMediaInput,
  PublishingFailure,
} from '../../../../publishingAdapters'
import { publishedMediaName } from '../../../utils/websiteDocument'
import { z } from 'zod'

type Manifest = Awaited<ReturnType<MdxWebsiteRepository['readManifest']>>['manifest']

/**
 * The image files to commit and the public path of each image. An image the
 * entry does not upload must already be on the website.
 */
export async function websiteMedia(props: {
  repo: MdxWebsiteRepository
  token: string
  target: string
  manifest: Manifest
  payload: PublishingPayload
  media: PublishingMediaInput[]
}) {
  const { repo, token, target, manifest, payload } = props
  const { github, contentsPath } = repo
  const bytes = new Map(props.media.map((item) => [item.info.name, item.bytes]))
  const mediaFiles: File[] = []
  const sources: Record<string, string> = {}
  for (const media of payload.media) {
    const extension = media.name.slice(media.name.lastIndexOf('.')).toLowerCase()
    if (!manifest.media.imageExtensions.includes(extension))
      throw new PublishingFailure(
        'rejected',
        `The website does not accept "${media.name}". Use ${manifest.media.imageExtensions.join(', ')} images.`,
      )
    if (media.size > manifest.media.maxImageBytes)
      throw new PublishingFailure(
        'rejected',
        `"${media.name}" is larger than the website’s ${(manifest.media.maxImageBytes / 1024 / 1024).toFixed(1)} MB image limit. Compress it first.`,
      )
    const name = publishedMediaName(media)
    const mediaPath = `${manifest.media.directory}/${payload.contentId}/${name}`
    const content = bytes.get(media.name)
    if (content) mediaFiles.push({ path: mediaPath, bytes: content })
    else if (
      !(await github({
        token,
        path: contentsPath(target, mediaPath, manifest.branch),
        schema: z.object({ sha: z.string() }).loose(),
        allowMissing: true,
      }))
    )
      throw new PublishingFailure(
        'rejected',
        `"${media.name}" is not on the website yet. An edit can only use images that were published before; publish new images in a new publication.`,
      )
    sources[media.name] = `${manifest.media.publicPath}/${payload.contentId}/${name}`
  }
  return { mediaFiles, sources }
}

/** Refuses an entry that names a project or plugin the website does not have. */
export async function assertWebsiteReferences(props: {
  repo: MdxWebsiteRepository
  token: string
  target: string
  manifest: Manifest
  entry: { projects: string[]; plugins: string[] }
}) {
  const { token, target, manifest, entry } = props
  const { readFile } = props.repo
  for (const [kind, ids] of [
    ['projects', entry.projects],
    ['plugins', entry.plugins],
  ] as const)
    for (const id of ids)
      if (
        !(await readFile({
          token,
          target,
          path: `${manifest.contentRoot}/${kind}/${id}.json`,
          ref: manifest.branch,
        }))
      )
        throw new PublishingFailure(
          'rejected',
          `The website has no ${kind.slice(0, -1)} "${id}".`,
        )
}
