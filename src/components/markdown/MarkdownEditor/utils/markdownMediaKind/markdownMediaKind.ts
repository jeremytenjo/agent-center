import {
  getProjectMedia,
  type ProjectMedia,
} from '../../../../../utils/project/projectMedia/projectMedia'

export type MarkdownMediaKind = ProjectMedia['kind']

export const DEFAULT_ACCEPTED_MEDIA_TYPES =
  'image/png,image/jpeg,image/gif,image/webp,image/avif'

export const CONTENT_ACCEPTED_MEDIA_TYPES =
  'image/png,image/jpeg,image/gif,image/webp,image/avif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,application/pdf'

/**
 * Classifies a Markdown `![alt](src)` target by its file extension.
 * Unknown extensions fall back to `image` so extensionless image URLs keep working.
 */
export function markdownMediaKind(props: { src: string }): {
  kind: MarkdownMediaKind
  media: ProjectMedia | undefined
} {
  const path = props.src.split(/[?#]/)[0] ?? ''
  const { media } = getProjectMedia({ path })
  return { kind: media?.kind ?? 'image', media }
}

/**
 * Checks whether a File matches a comma-separated accept list (MIME types or wildcards),
 * falling back to its filename extension when the browser omits `file.type`.
 */
export function matchesAcceptedMedia(props: { file: File; accept: string }): {
  accepted: boolean
} {
  const tokens = props.accept
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
  if (!tokens.length) return { accepted: false }
  const mime = (
    props.file.type ||
    getProjectMedia({ path: props.file.name }).media?.contentType ||
    ''
  ).toLowerCase()
  const lowerName = props.file.name.toLowerCase()
  const accepted = tokens.some((token) => {
    if (token.startsWith('.')) return lowerName.endsWith(token)
    if (token.endsWith('/*')) return mime.startsWith(token.slice(0, -1))
    return mime === token
  })
  return { accepted }
}
