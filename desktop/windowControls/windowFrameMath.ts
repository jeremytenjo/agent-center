import type { Rectangle } from 'electron'

import type { SavedWindowBounds } from '../windowPreferences/windowPreferences'

export const DEFAULT_WINDOW_WIDTH = 1440
export const DEFAULT_WINDOW_HEIGHT = 900
const MIN_VISIBLE_WIDTH = 100
const MIN_VISIBLE_HEIGHT = 50

export type DisplayWorkArea = Rectangle

export type ResolvedInitialWindowBounds = {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

function overlapArea(props: { a: Rectangle; b: Rectangle }): {
  width: number
  height: number
} {
  const left = Math.max(props.a.x, props.b.x)
  const right = Math.min(props.a.x + props.a.width, props.b.x + props.b.width)
  const top = Math.max(props.a.y, props.b.y)
  const bottom = Math.min(props.a.y + props.a.height, props.b.y + props.b.height)
  return {
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  }
}

function isReachableOnDisplay(props: {
  bounds: SavedWindowBounds
  workArea: DisplayWorkArea
}): { reachable: boolean } {
  const { width, height } = overlapArea({ a: props.bounds, b: props.workArea })
  const titleBarVisible =
    props.bounds.y >= props.workArea.y - 20 &&
    props.bounds.y <= props.workArea.y + props.workArea.height - 40
  return {
    reachable:
      width >= Math.min(MIN_VISIBLE_WIDTH, props.bounds.width) &&
      height >= Math.min(MIN_VISIBLE_HEIGHT, props.bounds.height) &&
      titleBarVisible,
  }
}

function clampToDisplay(props: {
  bounds: SavedWindowBounds
  workArea: DisplayWorkArea
}): { x: number; y: number; width: number; height: number } {
  const width = Math.min(props.bounds.width, props.workArea.width)
  const height = Math.min(props.bounds.height, props.workArea.height)
  const maxX = props.workArea.x + Math.max(0, props.workArea.width - width)
  const maxY = props.workArea.y + Math.max(0, props.workArea.height - height)
  return {
    x: Math.round(Math.min(Math.max(props.bounds.x, props.workArea.x), maxX)),
    y: Math.round(Math.min(Math.max(props.bounds.y, props.workArea.y), maxY)),
    width: Math.round(width),
    height: Math.round(height),
  }
}

/**
 * Resolves a project window's initial bounds from its saved frame and the
 * currently connected displays. Clamps off-screen frames onto a connected
 * display so windows never open unreachable after unplugging a monitor.
 */
export function resolveInitialWindowBounds(props: {
  saved?: SavedWindowBounds
  displays: DisplayWorkArea[]
  fallback?: { width: number; height: number }
}): { bounds: ResolvedInitialWindowBounds } {
  const fallbackWidth = props.fallback?.width ?? DEFAULT_WINDOW_WIDTH
  const fallbackHeight = props.fallback?.height ?? DEFAULT_WINDOW_HEIGHT
  if (!props.saved) {
    return {
      bounds: { width: fallbackWidth, height: fallbackHeight, maximized: false },
    }
  }
  const maximized = props.saved.maximized === true
  if (props.displays.length === 0) {
    return {
      bounds: {
        x: props.saved.x,
        y: props.saved.y,
        width: props.saved.width,
        height: props.saved.height,
        maximized,
      },
    }
  }
  const reachableDisplay = props.displays.find(
    (workArea) => isReachableOnDisplay({ bounds: props.saved!, workArea }).reachable,
  )
  if (reachableDisplay) {
    return {
      bounds: {
        x: props.saved.x,
        y: props.saved.y,
        width: Math.min(props.saved.width, reachableDisplay.width),
        height: Math.min(props.saved.height, reachableDisplay.height),
        maximized,
      },
    }
  }
  const clamped = clampToDisplay({ bounds: props.saved, workArea: props.displays[0]! })
  return {
    bounds: {
      x: clamped.x,
      y: clamped.y,
      width: clamped.width,
      height: clamped.height,
      maximized,
    },
  }
}

/**
 * Computes the next persisted bounds for a window. While Chat View is
 * narrowing the window, position still updates while the normal (non-chat)
 * size and maximized flag are preserved; Chat View saves its own size.
 */
export function nextSavedWindowBounds(props: {
  current: SavedWindowBounds
  previous?: SavedWindowBounds
  chatViewActive: boolean
}): { bounds: SavedWindowBounds } {
  if (!props.chatViewActive) return { bounds: props.current }
  return {
    bounds: {
      x: props.current.x,
      y: props.current.y,
      width: props.previous?.width ?? props.current.width,
      height: props.previous?.height ?? props.current.height,
      ...(props.previous?.maximized !== undefined
        ? { maximized: props.previous.maximized }
        : {}),
    },
  }
}
