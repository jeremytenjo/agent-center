import type { DockviewApi, IDockviewPanel } from 'dockview-react'

/**
 * The browser panel a shortcut came from. A shortcut pressed inside a native
 * preview names that preview, which is the focused tab even though dockview
 * never saw the click. Undefined when the event names no preview of this dock.
 */
export function previewPanel(props: {
  dock: DockviewApi | null
  /** A browser event whose detail may carry `previewId`. */
  event?: Event
  /** The preview id prefix of this dock, `workspace-<workspaceId>-`. */
  previewPrefix: string
}): { panel: IDockviewPanel | undefined } {
  const detail = (props.event as CustomEvent<{ previewId?: unknown }> | undefined)?.detail
  const previewId = typeof detail?.previewId === 'string' ? detail.previewId : null
  if (!props.dock || !previewId?.startsWith(props.previewPrefix))
    return { panel: undefined }
  return { panel: props.dock.getPanel(previewId.slice(props.previewPrefix.length)) }
}

/** The group a new browser tab opens in: the shortcut's preview's, else the active one. */
export function newTabGroup(props: Parameters<typeof previewPanel>[0]): {
  groupId: string | undefined
} {
  const { panel } = previewPanel(props)
  return { groupId: panel?.group.id ?? props.dock?.activeGroup?.id }
}

/** The browser tab a close shortcut closes: the shortcut's preview, else the active tab. */
export function tabToClose(props: Parameters<typeof previewPanel>[0]): {
  panel: IDockviewPanel | undefined
} {
  return { panel: previewPanel(props).panel ?? props.dock?.activePanel }
}

/** Asks the browser dock for a new tab beside the given preview. */
export function requestNewTab(props: { previewId?: string }): void {
  window.dispatchEvent(
    new CustomEvent('workspace-add-website', { detail: { previewId: props.previewId } }),
  )
}

/** Asks the browser dock to close the given preview's tab, or the active one. */
export function requestCloseTab(props: { previewId?: string }): void {
  window.dispatchEvent(
    new CustomEvent('workspace-close-active-website-tab', {
      detail: { previewId: props.previewId },
    }),
  )
}
