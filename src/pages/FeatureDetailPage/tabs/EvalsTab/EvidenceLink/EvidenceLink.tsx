import { useState } from 'react'
import { apiUrl } from '../../../../../utils/api/api/api'
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../../../../../components/ui/dialog'

export function EvidenceLink(props: {
  evidence: {
    id?: string
    type: string
    description: string
    path?: string
    url?: string
  }
  featureId?: string
  runId?: string
  preview?: boolean
}) {
  const [previewFailed, setPreviewFailed] = useState(false)
  const label = `${props.evidence.type}: ${props.evidence.description}`
  const safeUrl =
    props.evidence.url && /^https?:\/\//i.test(props.evidence.url)
      ? props.evidence.url
      : null
  const localUrl =
    props.featureId && props.runId && props.evidence.id && props.evidence.path
      ? apiUrl(
          `/api/features/${encodeURIComponent(props.featureId)}/evidence/${encodeURIComponent(props.runId)}/${encodeURIComponent(props.evidence.id)}`,
        )
      : null
  const mediaUrl = safeUrl ?? localUrl
  const location = props.evidence.path ?? safeUrl ?? ''
  const image =
    props.evidence.type === 'screenshot' ||
    (props.evidence.type === 'file' &&
      /\.(png|jpe?g|webp|gif)(?:[?#].*)?$/i.test(location))
  const video =
    props.evidence.type === 'recording' ||
    (props.evidence.type === 'file' && /\.(mp4|webm|ogv|mov)(?:[?#].*)?$/i.test(location))
  return (
    <div className='flex flex-col items-start gap-2'>
      {safeUrl ? (
        <a
          href={safeUrl}
          target='_blank'
          rel='noreferrer'
          className='text-xs text-primary underline-offset-4 hover:underline'
        >
          {label}
        </a>
      ) : (
        <span className='text-xs text-muted-foreground'>
          {label}
          {props.evidence.url ? ` · ${props.evidence.url}` : ''}
          {props.evidence.path ? ` · ${props.evidence.path}` : ''}
        </span>
      )}
      {props.preview && mediaUrl && !previewFailed && image ? (
        <Dialog>
          <DialogTrigger asChild>
            <button
              type='button'
              className='cursor-zoom-in rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
              aria-label={`Enlarge ${props.evidence.description}`}
            >
              <img
                src={mediaUrl}
                alt={props.evidence.description}
                loading='lazy'
                onError={() => setPreviewFailed(true)}
                className='max-h-96 max-w-full rounded-md border border-border object-contain'
              />
            </button>
          </DialogTrigger>
          <DialogContent className='max-h-[90vh] overflow-auto sm:max-w-[min(95vw,1200px)]'>
            <DialogHeader>
              <DialogTitle>Evidence screenshot</DialogTitle>
              <DialogDescription>{props.evidence.description}</DialogDescription>
            </DialogHeader>
            <img
              src={mediaUrl}
              alt={props.evidence.description}
              className='max-h-[75vh] w-full object-contain'
            />
          </DialogContent>
        </Dialog>
      ) : null}
      {props.preview && mediaUrl && !previewFailed && video ? (
        <video
          controls
          preload='metadata'
          src={mediaUrl}
          aria-label={props.evidence.description}
          onError={() => setPreviewFailed(true)}
          className='max-h-96 max-w-full rounded-md border border-border'
        />
      ) : null}
      {props.preview && previewFailed ? (
        <span className='text-xs text-muted-foreground'>
          Preview unavailable. The recorded evidence location is shown above.
        </span>
      ) : null}
    </div>
  )
}
