export type AttachmentPreviewKind =
  | 'image'
  | 'pdf'
  | 'video'
  | 'audio'
  | 'html'
  | 'docx'
  | 'text'
  | 'none'

const imageExtensions = [
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'bmp',
  'svg',
  'heic',
  'heif',
  'ico',
  'tif',
  'tiff',
]
const videoExtensions = ['mp4', 'mov', 'm4v', 'webm', '3gp', 'ogv']
const audioExtensions = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus']

const extensionMimeTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  heif: 'image/heif',
  ico: 'image/x-icon',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  '3gp': 'video/3gpp',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  opus: 'audio/opus',
  pdf: 'application/pdf',
  html: 'text/html',
  htm: 'text/html',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  json: 'application/json',
  xml: 'application/xml',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
}

const genericMimeTypes = new Set(['', 'application/octet-stream', 'binary/octet-stream'])

/**
 * Resolves a concrete MIME type for an attachment so `blob:` URLs and
 * `navigator.share` work even when an email client tagged the file as
 * `application/octet-stream`.
 */
export function resolveAttachmentMimeType(props: {
  filename: string
  mimeType: string
}): { mimeType: string } {
  const mime = props.mimeType.toLowerCase().split(';')[0]?.trim() ?? ''
  if (!genericMimeTypes.has(mime)) return { mimeType: mime }
  const extension = props.filename.toLowerCase().split('.').pop() ?? ''
  return {
    mimeType: extensionMimeTypes[extension] ?? (mime || 'application/octet-stream'),
  }
}
const textExtensions = [
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'xml',
  'yaml',
  'yml',
  'log',
  'ics',
  'vcf',
  'eml',
  'ini',
  'toml',
  'js',
  'jsx',
  'ts',
  'tsx',
  'css',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'c',
  'h',
  'cpp',
  'sh',
  'sql',
  'diff',
  'patch',
  'rtf',
]

/**
 * How the phone previews an attachment. Email clients often send
 * `application/octet-stream`, so the extension decides when the type does not.
 */
export function attachmentPreviewKind(props: { filename: string; mimeType: string }): {
  kind: AttachmentPreviewKind
} {
  const mime = props.mimeType.toLowerCase().split(';')[0]?.trim() ?? ''
  const extension = props.filename.toLowerCase().split('.').pop() ?? ''
  if (mime.startsWith('image/') || imageExtensions.includes(extension))
    return { kind: 'image' }
  if (mime === 'application/pdf' || extension === 'pdf') return { kind: 'pdf' }
  if (mime.startsWith('video/') || videoExtensions.includes(extension))
    return { kind: 'video' }
  if (mime.startsWith('audio/') || audioExtensions.includes(extension))
    return { kind: 'audio' }
  if (mime === 'text/html' || extension === 'html' || extension === 'htm')
    return { kind: 'html' }
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    extension === 'docx'
  )
    return { kind: 'docx' }
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    textExtensions.includes(extension)
  )
    return { kind: 'text' }
  return { kind: 'none' }
}
