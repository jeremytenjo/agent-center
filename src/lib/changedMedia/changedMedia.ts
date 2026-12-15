/** Content types of the media files an agent's changes show as media instead of a diff. */
export const mediaContentTypes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
}

export type ChangedMediaKind = 'image' | 'video' | 'audio'

/** The content type and kind of media a path names, from its extension. */
export function changedMedia(props: { path: string }): {
  contentType: string | null
  kind: ChangedMediaKind | null
} {
  const name = props.path.slice(props.path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  const contentType =
    dot > 0 ? (mediaContentTypes[name.slice(dot).toLowerCase()] ?? null) : null
  return {
    contentType,
    kind: contentType ? (contentType.split('/')[0] as ChangedMediaKind) : null,
  }
}
