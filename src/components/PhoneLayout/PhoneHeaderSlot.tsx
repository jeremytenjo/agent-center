import { createContext, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type Slot = {
  element: HTMLElement | null
  setElement: (element: HTMLElement | null) => void
}

const PhoneHeaderSlotContext = createContext<Slot | null>(null)

/** Lets a page put its own buttons in the phone header, beside the notifications bell. */
export function PhoneHeaderSlotProvider(props: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null)
  return (
    <PhoneHeaderSlotContext.Provider value={{ element, setElement }}>
      {props.children}
    </PhoneHeaderSlotContext.Provider>
  )
}

/** Where the phone header renders page actions. */
export function PhoneHeaderSlotTarget() {
  const slot = useContext(PhoneHeaderSlotContext)
  return <div ref={slot?.setElement} className='flex items-center gap-0.5 empty:hidden' />
}

/**
 * Renders its children in the phone header. Outside the phone layout, or
 * before the header mounts, it renders them in place.
 */
export function PhoneHeaderActions(props: { children: ReactNode }) {
  const slot = useContext(PhoneHeaderSlotContext)
  if (!slot) return <>{props.children}</>
  return slot.element ? createPortal(props.children, slot.element) : null
}
