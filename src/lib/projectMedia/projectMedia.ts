export type ProjectMedia = {
  kind: 'image' | 'video' | 'audio' | 'pdf'
  contentType: string
}

const mediaTypes: Record<string, ProjectMedia> = {
  png: { kind: 'image', contentType: 'image/png' },
  jpg: { kind: 'image', contentType: 'image/jpeg' },
  jpeg: { kind: 'image', contentType: 'image/jpeg' },
  gif: { kind: 'image', contentType: 'image/gif' },
  webp: { kind: 'image', contentType: 'image/webp' },
  avif: { kind: 'image', contentType: 'image/avif' },
  svg: { kind: 'image', contentType: 'image/svg+xml' },
  bmp: { kind: 'image', contentType: 'image/bmp' },
  ico: { kind: 'image', contentType: 'image/x-icon' },
  mp4: { kind: 'video', contentType: 'video/mp4' },
  webm: { kind: 'video', contentType: 'video/webm' },
  ogv: { kind: 'video', contentType: 'video/ogg' },
  mov: { kind: 'video', contentType: 'video/quicktime' },
  mp3: { kind: 'audio', contentType: 'audio/mpeg' },
  wav: { kind: 'audio', contentType: 'audio/wav' },
  ogg: { kind: 'audio', contentType: 'audio/ogg' },
  m4a: { kind: 'audio', contentType: 'audio/mp4' },
  flac: { kind: 'audio', contentType: 'audio/flac' },
  pdf: { kind: 'pdf', contentType: 'application/pdf' },
}

export function getProjectMedia(props: { path: string }) {
  const name = props.path.split(/[\\/]/).pop() ?? ''
  const extension = name.includes('.') ? name.split('.').pop()?.toLowerCase() : undefined
  return {
    media:
      extension && Object.hasOwn(mediaTypes, extension)
        ? mediaTypes[extension]
        : undefined,
  }
}
