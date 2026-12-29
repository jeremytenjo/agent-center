import {
  useEffect,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

/**
 * Where the desktop composer sits, measured from the window's bottom-right
 * corner so it stays docked there when the window resizes. A null height
 * fits the content.
 */
export type ComposerFrame = {
  right: number
  bottom: number
  width: number
  height: number | null
}

const storageKey = 'agent-center:email-composer-frame'
const MARGIN = 16
const MIN_WIDTH = 360
const MIN_HEIGHT = 320
const KEY_STEP = 16
export const DEFAULT_COMPOSER_FRAME: ComposerFrame = {
  right: MARGIN,
  bottom: MARGIN,
  width: 576,
  height: null,
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max))

/** Keeps the whole composer inside a window of the given size. */
export function fitComposerFrame(props: {
  frame: ComposerFrame
  viewport: { width: number; height: number }
}): ComposerFrame {
  const { frame, viewport } = props
  const width = clamp(frame.width, MIN_WIDTH, viewport.width - 2 * MARGIN)
  const height =
    frame.height === null
      ? null
      : clamp(frame.height, MIN_HEIGHT, viewport.height - 2 * MARGIN)
  return {
    width,
    height,
    right: clamp(frame.right, MARGIN, viewport.width - width - MARGIN),
    bottom: clamp(
      frame.bottom,
      MARGIN,
      viewport.height - (height ?? MIN_HEIGHT) - MARGIN,
    ),
  }
}

function readFrame(): ComposerFrame {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(storageKey) ?? 'null',
    ) as Partial<ComposerFrame> | null
    if (
      stored &&
      [stored.right, stored.bottom, stored.width].every(Number.isFinite) &&
      (stored.height === null || Number.isFinite(stored.height))
    )
      return stored as ComposerFrame
  } catch {
    /* a bad stored frame falls back to the corner */
  }
  return DEFAULT_COMPOSER_FRAME
}

const viewportSize = () => ({ width: window.innerWidth, height: window.innerHeight })

/** Follows the pointer from `start` until release, with `cursor` on the page meanwhile. */
function trackPointer(props: {
  start: ReactPointerEvent
  cursor: string
  onMove: (dx: number, dy: number) => void
}) {
  const { clientX, clientY } = props.start
  const previous = [document.body.style.cursor, document.body.style.userSelect]
  document.body.style.cursor = props.cursor
  document.body.style.userSelect = 'none'
  const move = (event: PointerEvent) =>
    props.onMove(event.clientX - clientX, event.clientY - clientY)
  const up = () => {
    ;[document.body.style.cursor, document.body.style.userSelect] = previous
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

/**
 * Moving and resizing the docked desktop composer: drag its header to move it
 * and its top-left corner to resize it (arrow keys work on the corner too).
 * Double-clicking the header docks it back in the corner. The frame is kept
 * inside the window and remembered for the next composer.
 */
export function useComposerFrame() {
  const [stored, setStored] = useState(readFrame)
  const [viewport, setViewport] = useState(viewportSize)
  useEffect(() => {
    const update = () => setViewport(viewportSize())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(stored))
    } catch {
      /* optional */
    }
  }, [stored])
  const frame = fitComposerFrame({ frame: stored, viewport })
  const update = (next: ComposerFrame) =>
    setStored(fitComposerFrame({ frame: next, viewport }))

  const startMove = (event: ReactPointerEvent<HTMLElement>) => {
    // Buttons in the header (Close) keep working.
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    event.preventDefault()
    const start = frame
    trackPointer({
      start: event,
      cursor: 'grabbing',
      onMove: (dx, dy) =>
        update({ ...start, right: start.right - dx, bottom: start.bottom - dy }),
    })
  }
  /** Resizes from the left edge (`x`), the top edge (`y`) or the corner (both). */
  const startResize =
    (axes: { x: boolean; y: boolean }) => (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const start = frame
      const startHeight =
        start.height ??
        (event.currentTarget
          .closest('[data-slot=dialog-content]')
          ?.getBoundingClientRect().height ||
          MIN_HEIGHT)
      trackPointer({
        start: event,
        cursor: axes.x && axes.y ? 'nwse-resize' : axes.x ? 'ew-resize' : 'ns-resize',
        onMove: (dx, dy) =>
          update({
            ...start,
            width: axes.x ? start.width - dx : start.width,
            height: axes.y ? startHeight - dy : start.height,
          }),
      })
    }
  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLElement>) => {
    const height =
      frame.height ??
      (event.currentTarget.closest('[data-slot=dialog-content]')?.getBoundingClientRect()
        .height ||
        MIN_HEIGHT)
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [KEY_STEP, 0],
      ArrowRight: [-KEY_STEP, 0],
      ArrowUp: [0, KEY_STEP],
      ArrowDown: [0, -KEY_STEP],
    }
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    update({ ...frame, width: frame.width + step[0], height: height + step[1] })
  }

  const style: CSSProperties = {
    right: frame.right,
    bottom: frame.bottom,
    width: frame.width,
    ...(frame.height === null ? {} : { height: frame.height }),
  }
  return {
    frame,
    style,
    sized: frame.height !== null,
    moveHandle: {
      onPointerDown: startMove,
      onDoubleClick: () => setStored(DEFAULT_COMPOSER_FRAME),
      title: 'Drag to move. Double-click to dock in the corner.',
      className: 'cursor-grab active:cursor-grabbing select-none',
    },
    resizeHandle: (
      <>
        <div
          aria-hidden='true'
          onPointerDown={startResize({ x: true, y: false })}
          className='absolute inset-y-4 left-0 z-10 w-1.5 cursor-ew-resize'
        />
        <div
          aria-hidden='true'
          onPointerDown={startResize({ x: false, y: true })}
          className='absolute inset-x-4 top-0 z-10 h-1.5 cursor-ns-resize'
        />
        <div
          role='separator'
          aria-label='Resize composer'
          aria-orientation='horizontal'
          tabIndex={0}
          title='Drag to resize. Arrow keys work too.'
          onPointerDown={startResize({ x: true, y: true })}
          onKeyDown={resizeWithKeyboard}
          className='absolute top-0 left-0 z-10 size-4 cursor-nwse-resize rounded-tl-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/40'
        />
      </>
    ),
  }
}
