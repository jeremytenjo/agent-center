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
]
const videoExtensions = ['mp4', 'mov', 'm4v', 'webm']
const audioExtensions = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus']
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
