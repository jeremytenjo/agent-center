import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'

const storageKey = 'agent-center:email-list-width'
const MIN_WIDTH = 260
const MAX_WIDTH = 720
const DEFAULT_WIDTH = 384

const clamp = (width: number): number =>
  Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)))

function readStoredWidth(): number {
  try {
    const stored = Number(window.localStorage.getItem(storageKey))
    return Number.isFinite(stored) && stored > 0 ? clamp(stored) : DEFAULT_WIDTH
  } catch {
    return DEFAULT_WIDTH
  }
}

/**
 * The desktop inbox's thread list width: restored from local storage and
 * resized by dragging its edge or with the arrow, Home and End keys.
 */
export function useEmailListWidth(): {
  width: number
  handle: ReactNode
} {
  const [width, setWidth] = useState(readStoredWidth)

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, String(width))
    } catch {
      /* optional */
    }
  }, [width])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = width
    const previousCursor = document.body.style.cursor
    const previousSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (move: PointerEvent): void =>
      setWidth(clamp(startWidth + move.clientX - startX))
    const onUp = (): void => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousSelect
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const resizeWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const next =
      event.key === 'ArrowLeft'
        ? width - 16
        : event.key === 'ArrowRight'
          ? width + 16
          : event.key === 'Home'
            ? MIN_WIDTH
            : event.key === 'End'
              ? MAX_WIDTH
              : null
    if (next === null) return
    event.preventDefault()
    setWidth(clamp(next))
  }

  const handle = (
    <div
      role='separator'
      aria-orientation='vertical'
      aria-label='Resize the message list'
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      title='Drag to resize. Double-click to reset.'
      onPointerDown={startResize}
      onKeyDown={resizeWithKeyboard}
      onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
      className='absolute inset-y-0 -right-0.5 z-20 hidden w-1.5 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none motion-reduce:transition-none @[720px]:block'
    />
  )

  return { width, handle }
}
