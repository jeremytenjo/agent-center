import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'

const storageKey = 'agent-center:email-reply-height'
const MIN_HEIGHT = 64
const DEFAULT_HEIGHT = 80
const MAX_HEIGHT = 560

function maxReplyHeight(): { max: number } {
  const viewportLimit =
    typeof window !== 'undefined' && window.innerHeight > 0
      ? Math.round(window.innerHeight * 0.6)
      : MAX_HEIGHT
  return { max: Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, viewportLimit)) }
}

function clampHeight(props: { height: number }): { height: number } {
  const { max } = maxReplyHeight()
  return { height: Math.round(Math.min(max, Math.max(MIN_HEIGHT, props.height))) }
}

function readStoredHeight(): { height: number | null } {
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return { height: null }
    const stored = Number(raw)
    return {
      height:
        Number.isFinite(stored) && stored > 0
          ? clampHeight({ height: stored }).height
          : null,
    }
  } catch {
    return { height: null }
  }
}

/**
 * Resizable height for the email reply textarea: auto-sizes until dragged or
 * adjusted with the keyboard, remembers the chosen height, and resets on
 * double-click.
 */
export function useReplyHeight(props: {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  disabled?: boolean
}): {
  height: number | null
  handle: ReactNode
} {
  const [height, setHeight] = useState<number | null>(() => readStoredHeight().height)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    try {
      if (height === null) window.localStorage.removeItem(storageKey)
      else window.localStorage.setItem(storageKey, String(height))
    } catch {
      /* optional */
    }
  }, [height])

  useEffect(() => () => cleanupRef.current?.(), [])

  const resetHeight = (): void => setHeight(null)

  const startResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || props.disabled) return
    event.preventDefault()
    const startY = event.clientY
    const measured = props.textareaRef.current?.getBoundingClientRect().height
    const startHeight =
      height ?? (measured && measured > 0 ? Math.round(measured) : DEFAULT_HEIGHT)
    const previousCursor = document.body.style.cursor
    const previousSelect = document.body.style.userSelect
    document.body.style.cursor = 'ns-resize'
    document.body.style.userSelect = 'none'

    const onMove = (move: PointerEvent): void => {
      setHeight(clampHeight({ height: startHeight + (startY - move.clientY) }).height)
    }
    const stop = (): void => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousSelect
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      cleanupRef.current = null
    }
    cleanupRef.current = stop
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (props.disabled) return
    const current =
      height ??
      Math.round(
        props.textareaRef.current?.getBoundingClientRect().height ?? DEFAULT_HEIGHT,
      )
    const { max } = maxReplyHeight()
    const next =
      event.key === 'ArrowUp'
        ? current + 24
        : event.key === 'ArrowDown'
          ? current - 24
          : event.key === 'Home'
            ? MIN_HEIGHT
            : event.key === 'End'
              ? max
              : null
    if (next === null) return
    event.preventDefault()
    setHeight(clampHeight({ height: next }).height)
  }

  const handle = (
    <div
      role='separator'
      aria-orientation='horizontal'
      aria-label='Resize reply composer'
      aria-valuemin={MIN_HEIGHT}
      aria-valuemax={MAX_HEIGHT}
      aria-valuenow={height ?? DEFAULT_HEIGHT}
      tabIndex={0}
      title='Drag to resize height. Double-click to reset.'
      onPointerDown={startResize}
      onKeyDown={resizeWithKeyboard}
      onDoubleClick={resetHeight}
      className='group/resize absolute inset-x-3 -top-1.5 z-10 flex h-3 cursor-ns-resize touch-none items-center justify-center focus-visible:outline-none'
    >
      <span className='h-0.5 w-8 rounded-full bg-transparent transition-colors group-hover/resize:bg-muted-foreground/50 group-focus-visible/resize:bg-primary/50 motion-reduce:transition-none' />
    </div>
  )

  return { height, handle }
}
