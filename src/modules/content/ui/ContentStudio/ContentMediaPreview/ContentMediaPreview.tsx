import { getProjectMedia } from '../../../../../lib/projectMedia/projectMedia'

/** Inline media preview for an attached file in the Content Studio inspector. */
export function ContentMediaPreview(props: { name: string; src: string }) {
  const kind = getProjectMedia({ path: props.name }).media?.kind
  if (kind === 'image')
    return (
      <img
        src={props.src}
        alt={props.name}
        loading='lazy'
        className='h-24 w-full object-contain'
      />
    )
  if (kind === 'video')
    return (
      <video
        aria-label={props.name}
        controls
        preload='none'
        src={props.src}
        className='max-h-44'
      />
    )
  if (kind === 'audio')
    return (
      <audio
        aria-label={props.name}
        controls
        preload='none'
        src={props.src}
        className='w-full'
      />
    )
  return null
}
