import type { PublicationSelection } from '../../../../../../../schemas/publishing.schema'
import type { ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import type { loadContent } from '../../../../content/contentIndex/contentIndex'
import { mediaLimit } from '../../../../content/contentRepository/utils/contentMarkdown'
import type { PublishingMedia } from '../../../publishingAdapters/publishingAdapters'
import { publishingMediaBytes } from '../../publishingPreview'

type Entry = Awaited<ReturnType<typeof loadContent>>['entry']

/** The selected attachments with their fingerprints, checked against the account's capabilities. */
export function previewMedia(props: {
  project: ActivityProject
  entry: Entry
  selection: PublicationSelection
  api: boolean
  capabilities: string[]
  errors: string[]
}) {
  const { entry, api, capabilities, errors } = props
  if (new Set(props.selection.media).size !== props.selection.media.length)
    errors.push('Select each attachment only once.')
  const selectedSize = entry.media
    .filter((item) => props.selection.media.includes(item.name))
    .reduce((size, item) => size + item.size, 0)
  if (selectedSize > mediaLimit) errors.push('Selected media must total at most 100 MiB.')
  const media: PublishingMedia[] =
    selectedSize > mediaLimit
      ? []
      : props.selection.media.flatMap((name) => {
          const asset = entry.media.find((item) => item.name === name)
          if (!asset || asset.lfsPointer) {
            errors.push('Materialize the colocated media file before publishing: ' + name)
            return []
          }
          const video = /\.(mp4|webm|mov)$/i.test(name)
          if (api && !capabilities.includes(video ? 'video' : 'images'))
            errors.push(
              'The selected account cannot upload ' + name + '. Use manual publication.',
            )
          const { fingerprint, bytes } = publishingMediaBytes({
            project: props.project,
            entryPath: entry.path,
            name,
          })
          return [
            {
              name,
              size: bytes.length,
              alt: entry.metadata.media.find((item) => item.path === name)?.alt,
              fingerprint,
            },
          ]
        })
  if (api && media.length > 1 && !capabilities.includes('multiple-media'))
    errors.push('The account only supports one attachment.')
  return { media }
}
