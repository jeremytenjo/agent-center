import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type HeaderContext = {
  element: HTMLElement | null
  setElement: (element: HTMLElement | null) => void
  /** The floating header's height in px, or null when the screen has none. */
  height: number | null
  setHeight: (height: number | null) => void
}

const PhoneHeaderContext = createContext<HeaderContext | null>(null)

/**
 * The phone header's shared state: the slot pages put buttons in, beside the
 * notifications bell, and the header's height, which the layout insets by.
 */
export function PhoneHeaderSlotProvider(props: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [height, setHeight] = useState<number | null>(null)
  return (
    <PhoneHeaderContext.Provider value={{ element, setElement, height, setHeight }}>
      {props.children}
    </PhoneHeaderContext.Provider>
  )
}

/** A ref that reports an element's height while it is mounted. */
export function useHeightRef(
  onHeight: (height: number | null) => void,
): (element: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (element: HTMLElement | null) => {
      if (!element) return undefined
      const report = (): void => onHeight(Math.round(element.offsetHeight))
      const observer = new ResizeObserver(report)
      observer.observe(element)
      report()
      return () => {
        observer.disconnect()
        onHeight(null)
      }
    },
    [onHeight],
  )
}

/** The floating header's height, for the layout's top inset. */
export function usePhoneHeaderHeight(): number | null {
  return useContext(PhoneHeaderContext)?.height ?? null
}

/** A ref for the header that keeps the layout's top inset in step with it. */
export function usePhoneHeaderRef(): ReturnType<typeof useHeightRef> {
  const setHeight = useContext(PhoneHeaderContext)?.setHeight
  return useHeightRef(useCallback((height) => setHeight?.(height), [setHeight]))
}

/** Where the phone header renders page actions. */
export function PhoneHeaderSlotTarget() {
  const slot = useContext(PhoneHeaderContext)
  return <div ref={slot?.setElement} className='flex items-center gap-0.5 empty:hidden' />
}

/**
 * Renders its children in the phone header. Outside the phone layout, or
 * before the header mounts, it renders them in place.
 */
export function PhoneHeaderActions(props: { children: ReactNode }) {
  const slot = useContext(PhoneHeaderContext)
  if (!slot) return <>{props.children}</>
  return slot.element ? createPortal(props.children, slot.element) : null
}
