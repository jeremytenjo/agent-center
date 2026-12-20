import type { KeyboardEvent, PointerEvent } from 'react'

/** Draggable resize edge shared by the project and Personal Assistant rails. */
export function AgentSidebarResizeHandle(props: {
  side?: 'left' | 'right'
  width: number
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void
}) {
  return (
    <div
      role='separator'
      aria-orientation='vertical'
      aria-label='Resize the agent sidebar'
      aria-valuemin={300}
      aria-valuemax={
        typeof window === 'undefined' ? 640 : Math.min(640, window.innerWidth - 360)
      }
      aria-valuenow={props.width}
      tabIndex={0}
      onPointerDown={props.onPointerDown}
      onKeyDown={props.onKeyDown}
      title='Drag to resize, or drag all the way in to hide the agent sidebar'
      className={
        props.side === 'right'
          ? 'absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none'
          : 'absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none'
      }
    />
  )
}
