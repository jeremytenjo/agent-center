import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { CheckIcon, EraserIcon, HandIcon, Undo2Icon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import { TransformComponent, TransformWrapper } from 'react-zoom-pan-pinch'
import { cn } from 'cn'
import {
  MAX_ZOOM_SCALE,
  ZoomControls,
} from '../../../../../components/ui/ZoomableImage/ZoomableImage'

type Stroke = { color: string; width: number; points: { x: number; y: number }[] }

const annotationColors = [
  '#ef4444',
  '#f59e0b',
  '#22c55e',
  '#3b82f6',
  '#ffffff',
  '#111111',
]

export function ImageAnnotator(props: {
  src: string
  fileName: string
  onSave?: (file: File) => void
}) {
  const [color, setColor] = useState(annotationColors[0])
  const [width, setWidth] = useState(4)
  // Left-drag draws; the hand tool (or the middle mouse button) pans a zoomed image.
  const [panning, setPanning] = useState(false)
  const annotation = useAnnotationCanvas({ color, width })
  const { imageRef, canvasRef, fit, start, move, end } = annotation

  const save = (): void => {
    const image = imageRef.current
    if (!image || !props.onSave) return
    exportAnnotatedImage({
      image,
      strokes: annotation.strokes(),
      fileName: props.fileName,
      onSave: props.onSave,
    })
  }

  return (
    <div className='flex min-h-0 flex-col gap-2'>
      <AnnotationToolbar
        annotation={annotation}
        color={color}
        setColor={setColor}
        width={width}
        setWidth={setWidth}
        panning={panning}
        setPanning={setPanning}
        onSave={props.onSave ? save : undefined}
      />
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

type AnnotationCanvas = ReturnType<typeof useAnnotationCanvas>

function AnnotationToolbar(props: {
  annotation: AnnotationCanvas
  color: string
  setColor: (color: string) => void
  width: number
  setWidth: (width: number) => void
  panning: boolean
  setPanning: (update: (current: boolean) => boolean) => void
  onSave?: () => void
}) {
  const { color, setColor, width, setWidth, panning, setPanning } = props
  const { undo, clear, ready, strokeCount } = props.annotation
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <Button
        type='button'
        size='icon-sm'
        variant='outline'
        aria-label='Undo stroke'
        title='Undo stroke'
        onClick={undo}
        disabled={strokeCount === 0}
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
        disabled={strokeCount === 0}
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
              color === value && 'ring-2 ring-ring ring-offset-1 ring-offset-background',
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
          onClick={props.onSave}
          disabled={!ready}
        >
          <CheckIcon className='size-3.5' />
          Save annotated image
        </Button>
      ) : null}
    </div>
  )
}

/**
 * The drawing layer over the image: strokes kept in unzoomed image
 * coordinates, a canvas sized to the image's layout, and pointer handlers.
 */
function useAnnotationCanvas(props: { color: string; width: number }) {
  const imageRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const strokesRef = useRef<Stroke[]>([])
  const drawingRef = useRef<Stroke | null>(null)
  const [ready, setReady] = useState(false)
  const [version, setVersion] = useState(0)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    drawStrokes({ canvas, context, strokes: strokesRef.current })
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

  const redraw = (): void => {
    draw()
    setVersion((current) => current + 1)
  }

  const start = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const stroke: Stroke = {
      color: props.color,
      width: props.width,
      points: [pointFor(event)],
    }
    strokesRef.current.push(stroke)
    drawingRef.current = stroke
    redraw()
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
    redraw()
  }

  const clear = (): void => {
    strokesRef.current = []
    redraw()
  }

  return {
    imageRef,
    canvasRef,
    ready,
    fit,
    start,
    move,
    end,
    undo,
    clear,
    strokeCount: strokesRef.current.length,
    strokes: () => strokesRef.current,
  }
}

function pointFor(event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } {
  const canvas = event.currentTarget
  const bounds = canvas.getBoundingClientRect()
  // Strokes are stored unzoomed, so they stay put as the zoom changes.
  const zoom = canvas.offsetWidth ? bounds.width / canvas.offsetWidth : 1
  return {
    x: (event.clientX - bounds.left) / zoom,
    y: (event.clientY - bounds.top) / zoom,
  }
}

function drawStrokes(props: {
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
  strokes: Stroke[]
}) {
  const { canvas, context } = props
  const ratio = window.devicePixelRatio || 1
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, canvas.width / ratio, canvas.height / ratio)
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const stroke of props.strokes) {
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
}

/** Burns the strokes into a full-resolution PNG copy of the image. */
function exportAnnotatedImage(props: {
  image: HTMLImageElement
  strokes: Stroke[]
  fileName: string
  onSave: (file: File) => void
}) {
  const { image } = props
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
  for (const stroke of props.strokes) {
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
    props.onSave(new File([blob], `${base}-annotated.png`, { type: 'image/png' }))
  }, 'image/png')
}
