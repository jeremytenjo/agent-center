import { useRef, useState } from 'react'
import type { DragEvent } from 'react'

function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes('Files')
}

/** Files dropped from Finder or another app, ignoring in-app drags. */
export function droppedFiles(dataTransfer: DataTransfer): File[] {
  const files = Array.from(dataTransfer.files)
  if (files.length > 0) return files
  return Array.from(dataTransfer.items)
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
}

/** Drag-and-drop target for attaching files; only reacts to drags that carry files. */
export function useFileDrop(options: {
  disabled: boolean
  onFiles: (files: File[]) => void
}) {
  const [dragging, setDragging] = useState(false)
  const depth = useRef(0)
  const reset = (): void => {
    depth.current = 0
    setDragging(false)
  }
  const handlers = {
    onDragEnter: (event: DragEvent<HTMLElement>): void => {
      if (options.disabled || !carriesFiles(event)) return
      event.preventDefault()
      depth.current += 1
      setDragging(true)
    },
    onDragOver: (event: DragEvent<HTMLElement>): void => {
      if (options.disabled || !carriesFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (event: DragEvent<HTMLElement>): void => {
      if (options.disabled || !carriesFiles(event)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setDragging(false)
    },
    onDrop: (event: DragEvent<HTMLElement>): void => {
      if (options.disabled || !carriesFiles(event)) return
      event.preventDefault()
      reset()
      const files = droppedFiles(event.dataTransfer)
      if (files.length > 0) options.onFiles(files)
    },
  }
  return { dragging, handlers }
}
