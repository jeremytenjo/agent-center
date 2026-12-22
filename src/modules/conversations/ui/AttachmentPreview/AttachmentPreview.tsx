import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  CheckIcon,
  EraserIcon,
  FileTextIcon,
  HandIcon,
  ImageIcon,
  PlayIcon,
  Undo2Icon,
  XIcon,
} from 'lucide-react'

import { Button } from '@agent-center/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@agent-center/components/ui/dialog'
import { TransformComponent, TransformWrapper } from 'react-zoom-pan-pinch'
import { cn } from 'cn'
import {
  MAX_ZOOM_SCALE,
  ZoomControls,
} from '@agent-center/components/ui/ZoomableImage/ZoomableImage'

type AttachmentPreviewProps = {
  file: File
  onRemove: () => void
  onReplace?: (file: File) => void
  className?: string
}

type Stroke = { color: string; width: number; points: { x: number; y: number }[] }

const annotationColors = [
  '#ef4444',
  '#f59e0b',
  '#22c55e',
  '#3b82f6',
  '#ffffff',
  '#111111',
]

function ImageAnnotator(props: {
  src: string
  fileName: string
  onSave?: (file: File) => void
}) {
  const imageRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const strokesRef = useRef<Stroke[]>([])
  const drawingRef = useRef<Stroke | null>(null)
  const [color, setColor] = useState(annotationColors[0])
  const [width, setWidth] = useState(4)
  const [ready, setReady] = useState(false)
  const [version, setVersion] = useState(0)
  // Left-drag draws; the hand tool (or the middle mouse button) pans a zoomed image.
  const [panning, setPanning] = useState(false)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const ratio = window.devicePixelRatio || 1
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, canvas.width / ratio, canvas.height / ratio)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    for (const stroke of strokesRef.current) {
      if (stroke.points.length === 0) continue
      context.strokeStyle = stroke.color
      context.lineWidth = stroke.width
      context.beginPath()
      context.moveTo(stroke.points[0].x, stroke.points[0].y)
      for (const point of stroke.points.slice(1)) context.lineTo(point.x, point.y)
      if (stroke.points.length === 1)
        context.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1)
      context.stroke()
    }
  }, [])

  const fit = useCallback(() => {
    const image = imageRef.current
    const canvas = canvasRef.current
    if (!image || !canvas || !image.naturalWidth) return
    // Layout size, not the on-screen size: zooming scales both layers together.
    const width = image.offsetWidth
    const height = image.offsetHeight
    if (width === 0 || height === 0) return
    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    setReady(true)
    draw()
  }, [draw])

  useEffect(() => {
    const image = imageRef.current
    if (!image) return
    const observer = new ResizeObserver(fit)
    observer.observe(image)
    return () => observer.disconnect()
  }, [fit])

  useEffect(() => {
    draw()
  }, [draw, version])

  const pointFor = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): { x: number; y: number } => {
    const canvas = event.currentTarget
    const bounds = canvas.getBoundingClientRect()
    // Strokes are stored unzoomed, so they stay put as the zoom changes.
    const zoom = canvas.offsetWidth ? bounds.width / canvas.offsetWidth : 1
    return {
      x: (event.clientX - bounds.left) / zoom,
      y: (event.clientY - bounds.top) / zoom,
    }
  }

  const start = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const stroke: Stroke = { color, width, points: [pointFor(event)] }
    strokesRef.current.push(stroke)
    drawingRef.current = stroke
    draw()
    setVersion((current) => current + 1)
  }

  const move = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const stroke = drawingRef.current
    if (!stroke) return
    stroke.points.push(pointFor(event))
    draw()
  }

  const end = (): void => {
    drawingRef.current = null
    setVersion((current) => current + 1)
  }

  const undo = (): void => {
    strokesRef.current.pop()
    draw()
    setVersion((current) => current + 1)
  }

  const clear = (): void => {
    strokesRef.current = []
    draw()
    setVersion((current) => current + 1)
  }

  const save = (): void => {
    const image = imageRef.current
    if (!image || !props.onSave) return
    const output = document.createElement('canvas')
    output.width = image.naturalWidth
    output.height = image.naturalHeight
    const context = output.getContext('2d')
    if (!context) return
    context.drawImage(image, 0, 0)
    const scaleX = image.naturalWidth / image.offsetWidth
    const scaleY = image.naturalHeight / image.offsetHeight
    context.lineCap = 'round'
    context.lineJoin = 'round'
    for (const stroke of strokesRef.current) {
      if (stroke.points.length === 0) continue
      context.strokeStyle = stroke.color
      context.lineWidth = stroke.width * ((scaleX + scaleY) / 2)
      context.beginPath()
      context.moveTo(stroke.points[0].x * scaleX, stroke.points[0].y * scaleY)
      for (const point of stroke.points.slice(1))
        context.lineTo(point.x * scaleX, point.y * scaleY)
      context.stroke()
    }
    output.toBlob((blob) => {
      if (!blob) return
      const base = props.fileName.replace(/\.[^.]+$/, '')
      props.onSave?.(new File([blob], `${base}-annotated.png`, { type: 'image/png' }))
    }, 'image/png')
  }

  return (
    <div className='flex min-h-0 flex-col gap-2'>
      <div className='flex flex-wrap items-center gap-2'>
        <Button
          type='button'
          size='icon-sm'
          variant='outline'
          aria-label='Undo stroke'
          title='Undo stroke'
          onClick={undo}
          disabled={strokesRef.current.length === 0}
        >
          <Undo2Icon />
        </Button>
        <Button
          type='button'
          size='icon-sm'
          variant='outline'
          aria-label='Clear drawing'
          title='Clear drawing'
          onClick={clear}
          disabled={strokesRef.current.length === 0}
        >
          <EraserIcon />
        </Button>
        <Button
          type='button'
          size='icon-sm'
          variant={panning ? 'secondary' : 'outline'}
          aria-label='Pan'
          title='Pan the zoomed image (or drag with the middle mouse button)'
          aria-pressed={panning}
          onClick={() => setPanning((current) => !current)}
        >
          <HandIcon />
        </Button>
        <div className='flex items-center gap-1'>
          {annotationColors.map((value) => (
            <button
              key={value}
              type='button'
              aria-label={`Draw with ${value}`}
              title={`Draw with ${value}`}
              onClick={() => setColor(value)}
              className={cn(
                'size-5 rounded-full border border-border transition-transform hover:scale-110',
                color === value &&
                  'ring-2 ring-ring ring-offset-1 ring-offset-background',
              )}
              style={{ background: value }}
            />
          ))}
        </div>
        <label className='flex items-center gap-1.5 text-xs text-muted-foreground'>
          Size
          <input
            type='range'
            min={1}
            max={12}
            value={width}
            onChange={(event) => setWidth(Number(event.target.value))}
            className='w-20 accent-foreground'
            aria-label='Stroke size'
          />
        </label>
        {props.onSave ? (
          <Button
            type='button'
            size='sm'
            className='ml-auto gap-1'
            onClick={save}
            disabled={!ready}
          >
            <CheckIcon className='size-3.5' />
            Save annotated image
          </Button>
        ) : null}
      </div>
      <div className='relative h-[68vh] overflow-hidden rounded-lg bg-muted/20'>
        <TransformWrapper
          minScale={1}
          maxScale={MAX_ZOOM_SCALE}
          centerOnInit
          doubleClick={{ disabled: true }}
          wheel={{ step: 0.15 }}
          panning={{ allowLeftClickPan: panning, allowMiddleClickPan: true }}
        >
          <TransformComponent
            wrapperClass={cn(
              '!h-full !w-full',
              panning && 'cursor-grab active:cursor-grabbing',
            )}
            contentClass='!h-full !w-full flex items-center justify-center p-1'
          >
            <div className='relative inline-block'>
              <img
                ref={imageRef}
                src={props.src}
                alt={props.fileName}
                draggable={false}
                onLoad={fit}
                className='block max-h-[calc(68vh-0.5rem)] max-w-full select-none rounded-md object-contain'
              />
              <canvas
                ref={canvasRef}
                aria-label='Draw on image'
                className={cn(
                  'absolute inset-0 touch-none rounded-md',
                  panning ? 'pointer-events-none' : 'cursor-crosshair',
                )}
                onPointerDown={start}
                onPointerMove={move}
                onPointerUp={end}
                onPointerLeave={end}
              />
            </div>
          </TransformComponent>
          <ZoomControls />
        </TransformWrapper>
      </div>
    </div>
  )
}

export function AttachmentPreview(props: AttachmentPreviewProps) {
  const isImage = props.file.type.startsWith('image/')
  const isVideo = props.file.type.startsWith('video/')
  const isMedia = isImage || isVideo
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  useEffect(() => {
    if (!isMedia) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(props.file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [isMedia, props.file])

  const thumbnail = isMedia ? (
    previewUrl ? (
      isVideo ? (
        <>
          <video
            src={previewUrl}
            muted
            playsInline
            preload='metadata'
            className='size-full object-cover'
          />
          <span className='absolute inset-0 flex items-center justify-center bg-black/25'>
            <PlayIcon aria-hidden='true' className='size-5 text-white' />
          </span>
        </>
      ) : (
        <img src={previewUrl} alt='' className='size-full object-cover' />
      )
    ) : (
      <span className='flex size-full items-center justify-center text-muted-foreground'>
        <ImageIcon aria-hidden='true' className='size-5' />
      </span>
    )
  ) : null

  if (isMedia) {
    return (
      <div
        className={cn(
          'relative size-16 shrink-0 overflow-hidden rounded-lg border border-border/80 bg-background',
          props.className,
        )}
      >
        {previewUrl ? (
          <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
            <DialogTrigger asChild>
              <button
                type='button'
                className='group relative block size-full cursor-zoom-in overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring'
                aria-label={`Preview ${props.file.name}`}
              >
                {thumbnail}
              </button>
            </DialogTrigger>
            <DialogContent className='sm:max-w-4xl'>
              <DialogHeader>
                <DialogTitle className='sr-only'>{props.file.name}</DialogTitle>
                <DialogDescription className='sr-only'>
                  Attachment preview
                </DialogDescription>
              </DialogHeader>
              {isImage ? (
                <ImageAnnotator
                  src={previewUrl}
                  fileName={props.file.name}
                  onSave={
                    props.onReplace
                      ? (next) => {
                          props.onReplace?.(next)
                          setPreviewOpen(false)
                        }
                      : undefined
                  }
                />
              ) : (
                <video
                  src={previewUrl}
                  controls
                  autoPlay
                  className='max-h-[70vh] w-full rounded-md'
                />
              )}
            </DialogContent>
          </Dialog>
        ) : (
          <span className='flex size-full items-center justify-center text-muted-foreground'>
            <ImageIcon aria-hidden='true' className='size-5' />
          </span>
        )}
        <button
          type='button'
          aria-label={`Remove ${props.file.name}`}
          title={`Remove ${props.file.name}`}
          onClick={props.onRemove}
          className='absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-background/85 text-foreground shadow-sm backdrop-blur transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
        >
          <XIcon aria-hidden='true' className='size-3' />
        </button>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-card/60 py-1 pl-2 pr-1 text-xs text-foreground',
        props.className,
      )}
    >
      <FileTextIcon
        aria-hidden='true'
        className='size-3.5 shrink-0 text-muted-foreground'
      />
      <span className='min-w-0 max-w-52 truncate'>{props.file.name}</span>
      <Button
        type='button'
        size='icon-xs'
        variant='ghost'
        className='size-6 shrink-0'
        aria-label={`Remove ${props.file.name}`}
        onClick={props.onRemove}
      >
        <XIcon className='size-3' />
      </Button>
    </div>
  )
}
