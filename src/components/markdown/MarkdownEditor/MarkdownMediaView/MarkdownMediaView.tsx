import {
  createContext,
  SetStateAction,
  Dispatch,
  useContext,
  useEffect,
  useState,
} from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import {
  ExternalLinkIcon,
  FileTextIcon,
  FilmIcon,
  ImageOffIcon,
  Volume2Icon,
} from 'lucide-react'

import { cn } from 'cn'
import { markdownMediaKind } from '../utils/markdownMediaKind/markdownMediaKind'
import { MediaCopyMenu } from './MediaCopyMenu/MediaCopyMenu'

type MarkdownMediaContextValue = {
  resolveImageUrl?: (src: string) => string | undefined
}

export const MarkdownMediaContext = createContext<MarkdownMediaContextValue>({})

const lazyMediaAttributes = { loading: 'lazy' } as Record<string, string>

function mediaLabel(props: { alt: string; src: string }): { label: string } {
  const alt = props.alt.trim()
  if (alt) return { label: alt }
  const raw = (props.src.split(/[?#]/)[0] ?? '').split(/[\\/]/).pop() ?? props.src
  try {
    return { label: decodeURIComponent(raw) || props.src }
  } catch {
    return { label: raw || props.src }
  }
}

/**
 * Renders Markdown `![alt](src)` nodes as the appropriate media player or preview
 * (image, video, audio, or PDF attachment) while keeping the underlying Markdown
 * syntax intact.
 */
export function MarkdownMediaView(props: NodeViewProps) {
  const { resolveImageUrl } = useContext(MarkdownMediaContext)
  const src = typeof props.node.attrs.src === 'string' ? props.node.attrs.src : ''
  const alt = typeof props.node.attrs.alt === 'string' ? props.node.attrs.alt : ''
  const title = typeof props.node.attrs.title === 'string' ? props.node.attrs.title : ''
  const resolvedSrc = resolveImageUrl?.(src) ?? src
  const { kind } = markdownMediaKind({ src })
  const { label } = mediaLabel({ alt, src })
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [resolvedSrc])

  const selectedRing = props.selected && 'ring-2 ring-ring'

  if (kind === 'video') {
    return renderVideoPreview({
      src,
      failed,
      selectedRing,
      label,
      resolvedSrc,
      title,
      setFailed,
      alt,
    })
  }

  if (kind === 'audio') {
    return (
      <NodeViewWrapper
        as='figure'
        contentEditable={false}
        data-markdown-src={src}
        data-media-kind='audio'
        className='my-3 max-w-xl select-none'
      >
        <div
          className={cn(
            'flex flex-col gap-2 rounded-lg border bg-card p-3',
            selectedRing,
          )}
        >
          <div className='flex items-center gap-2 text-xs'>
            <Volume2Icon
              aria-hidden='true'
              className='size-4 shrink-0 text-muted-foreground'
            />
            <figcaption className='truncate font-medium text-foreground'>
              {label}
            </figcaption>
          </div>
          {failed ? (
            <p className='text-xs text-muted-foreground'>Audio unavailable</p>
          ) : (
            <audio
              src={resolvedSrc}
              controls
              preload='metadata'
              aria-label={label}
              title={title || undefined}
              onError={() => setFailed(true)}
              className='w-full'
              {...lazyMediaAttributes}
            />
          )}
        </div>
      </NodeViewWrapper>
    )
  }

  if (kind === 'pdf') {
    return (
      <NodeViewWrapper
        as='figure'
        contentEditable={false}
        data-markdown-src={src}
        data-media-kind='pdf'
        className='my-3 max-w-xl select-none'
      >
        <div
          className={cn(
            'flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-xs',
            selectedRing,
          )}
        >
          <div className='flex min-w-0 items-center gap-2'>
            <FileTextIcon
              aria-hidden='true'
              className='size-4 shrink-0 text-muted-foreground'
            />
            <span className='truncate font-medium text-foreground'>{label}</span>
            <span className='shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase text-muted-foreground'>
              PDF
            </span>
          </div>
          {resolvedSrc && (
            <a
              href={resolvedSrc}
              target='_blank'
              rel='noreferrer'
              className='inline-flex shrink-0 items-center gap-1 text-muted-foreground underline hover:text-foreground'
            >
              Open
              <ExternalLinkIcon aria-hidden='true' className='size-3' />
            </a>
          )}
        </div>
      </NodeViewWrapper>
    )
  }

  return (
    <NodeViewWrapper
      as='figure'
      contentEditable={false}
      data-markdown-src={src}
      data-media-kind='image'
      className='my-3 max-w-full select-none'
    >
      {failed ? (
        <div
          className={cn(
            'flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground',
            selectedRing,
          )}
        >
          <ImageOffIcon aria-hidden='true' className='size-4 shrink-0' />
          <span className='truncate font-medium text-foreground'>{label}</span>
          <span className='shrink-0'>Image unavailable</span>
        </div>
      ) : (
        <MediaCopyMenu url={resolvedSrc} label={label}>
          <img
            src={resolvedSrc}
            alt={alt}
            title={title || undefined}
            loading='lazy'
            onError={() => setFailed(true)}
            className={cn('max-h-80 max-w-full rounded-lg object-contain', selectedRing)}
          />
        </MediaCopyMenu>
      )}
    </NodeViewWrapper>
  )
}

function renderVideoPreview({
  src,
  failed,
  selectedRing,
  label,
  resolvedSrc,
  title,
  setFailed,
  alt,
}: {
  src: string
  failed: boolean
  selectedRing: string | boolean
  label: string
  resolvedSrc: string
  title: string
  setFailed: Dispatch<SetStateAction<boolean>>
  alt: string
}) {
  return (
    <NodeViewWrapper
      as='figure'
      contentEditable={false}
      data-markdown-src={src}
      data-media-kind='video'
      className='my-3 max-w-full select-none'
    >
      {failed ? (
        <div
          className={cn(
            'flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground',
            selectedRing,
          )}
        >
          <FilmIcon aria-hidden='true' className='size-4 shrink-0' />
          <span className='truncate font-medium text-foreground'>{label}</span>
          <span className='shrink-0'>Video unavailable</span>
        </div>
      ) : (
        <video
          src={resolvedSrc}
          controls
          preload='metadata'
          width={640}
          height={360}
          aria-label={label}
          title={title || undefined}
          onError={() => setFailed(true)}
          className={cn(
            'h-auto max-h-96 w-full max-w-2xl rounded-lg bg-muted',
            selectedRing,
          )}
          {...lazyMediaAttributes}
        />
      )}
      {alt && (
        <figcaption className='mt-1 text-xs text-muted-foreground'>{alt}</figcaption>
      )}
    </NodeViewWrapper>
  )
}
