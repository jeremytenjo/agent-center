import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'
const fallbackLayoutWidth = 1200
const fallbackLayoutHeight = 800

type DockableWorkspaceLayoutGrid = {
  root: unknown
  width: number
  height: number
  [key: string]: unknown
}

type DockableWorkspaceLayout = {
  grid: DockableWorkspaceLayoutGrid
  panels: Record<string, unknown>
  [key: string]: unknown
}

export type GetDockableWorkspaceLayoutDimensionProps = { value: unknown }
function getDockableWorkspaceLayoutDimension(
  props: GetDockableWorkspaceLayoutDimensionProps,
) {
  const isUsableDimension =
    typeof props.value === 'number' && Number.isFinite(props.value) && props.value > 0
  return { isUsableDimension }
}

export type GetDockableWorkspaceLayoutGridProps = { layout: unknown }
function getDockableWorkspaceLayoutGrid(props: GetDockableWorkspaceLayoutGridProps) {
  if (!props.layout || typeof props.layout !== 'object') return { grid: null }
  const layout = props.layout as DockableWorkspaceLayout
  if (!layout.grid || typeof layout.grid !== 'object') return { grid: null }
  if (!layout.grid.root || typeof layout.grid.root !== 'object') return { grid: null }
  const grid = layout.grid
  return { grid }
}

export type NormalizeDockableWorkspaceLayoutProps = {
  layout: unknown
  fallbackLayout?: unknown
  width?: number
  height?: number
}

/**
 * Keeps the saved dockview layout usable even when it is captured before the
 * workspace has been measured (e.g. on first mount) by falling back to the
 * previously saved dimensions, the current container size, or the defaults.
 */
export function normalizeDockableWorkspaceLayout(
  props: NormalizeDockableWorkspaceLayoutProps,
) {
  const gridResult = getDockableWorkspaceLayoutGrid({ layout: props.layout })
  if (!gridResult.grid) return { layout: null }
  if (!props.layout || typeof props.layout !== 'object') return { layout: null }
  const layout = props.layout as DockableWorkspaceLayout
  if (!layout.panels || typeof layout.panels !== 'object') return { layout: null }
  const fallbackGridResult = getDockableWorkspaceLayoutGrid({
    layout: props.fallbackLayout,
  })
  const widthIsUsable = getDockableWorkspaceLayoutDimension({
    value: gridResult.grid.width,
  }).isUsableDimension
  const heightIsUsable = getDockableWorkspaceLayoutDimension({
    value: gridResult.grid.height,
  }).isUsableDimension
  const fallbackWidthIsUsable = getDockableWorkspaceLayoutDimension({
    value: fallbackGridResult.grid?.width,
  }).isUsableDimension
  const fallbackHeightIsUsable = getDockableWorkspaceLayoutDimension({
    value: fallbackGridResult.grid?.height,
  }).isUsableDimension
  const containerWidthIsUsable = getDockableWorkspaceLayoutDimension({
    value: props.width,
  }).isUsableDimension
  const containerHeightIsUsable = getDockableWorkspaceLayoutDimension({
    value: props.height,
  }).isUsableDimension
  let width = fallbackLayoutWidth
  if (widthIsUsable) width = gridResult.grid.width
  if (!widthIsUsable && fallbackWidthIsUsable) width = fallbackGridResult.grid!.width
  if (!widthIsUsable && !fallbackWidthIsUsable && containerWidthIsUsable)
    width = props.width as number
  let height = fallbackLayoutHeight
  if (heightIsUsable) height = gridResult.grid.height
  if (!heightIsUsable && fallbackHeightIsUsable) height = fallbackGridResult.grid!.height
  if (!heightIsUsable && !fallbackHeightIsUsable && containerHeightIsUsable)
    height = props.height as number
  const normalizedLayout: DockableWorkspaceLayout = {
    ...layout,
    grid: { ...gridResult.grid, width, height },
  }
  return { layout: normalizedLayout }
}

export type NormalizeDockableWorkspaceLayoutReturn = ReturnType<
  typeof normalizeDockableWorkspaceLayout
>

export type SaveDockableWorkspaceLayoutProps = {
  layout: unknown
  storageKey: string
  width?: number
  height?: number
}

export function saveDockableWorkspaceLayout(props: SaveDockableWorkspaceLayoutProps) {
  if (typeof window === 'undefined') return { saved: false }
  const previousLayoutResult = loadDockableWorkspaceLayout({
    storageKey: props.storageKey,
  })
  const layoutResult = normalizeDockableWorkspaceLayout({
    layout: props.layout,
    fallbackLayout: previousLayoutResult.layout,
    width: props.width,
    height: props.height,
  })
  if (!layoutResult.layout) return { saved: false }
  try {
    window.localStorage.setItem(
      projectStorageKey({ key: props.storageKey }),
      JSON.stringify(layoutResult.layout),
    )
    return { saved: true }
  } catch {
    return { saved: false }
  }
}

export type LoadDockableWorkspaceLayoutProps = { storageKey: string }

export function loadDockableWorkspaceLayout(props: LoadDockableWorkspaceLayoutProps) {
  if (typeof window === 'undefined') return { layout: null }
  try {
    const stored = window.localStorage.getItem(
      projectStorageKey({ key: props.storageKey }),
    )
    if (!stored) return { layout: null }
    const parsed: unknown = JSON.parse(stored)
    const layoutResult = normalizeDockableWorkspaceLayout({ layout: parsed })
    if (!layoutResult.layout) return { layout: null }
    return { layout: layoutResult.layout }
  } catch {
    return { layout: null }
  }
}

export type LoadDockableWorkspaceLayoutReturn = ReturnType<
  typeof loadDockableWorkspaceLayout
>
