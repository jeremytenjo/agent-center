import { useEffect, useRef, type RefObject } from 'react'

/** Closes a popup on Escape or a pointer press outside it. */
export function useDismissOnOutside(props: {
  open: boolean
  ref: RefObject<HTMLElement | null>
  close: () => void
}) {
  const close = useRef(props.close)
  close.current = props.close
  const { open, ref } = props
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (ref.current?.contains(event.target as Node)) return
      close.current()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close.current()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open, ref])
}
