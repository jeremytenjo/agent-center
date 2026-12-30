import {
  type BuiltInContextMenuItem,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanel,
  type ReactContextMenuItemConfig,
} from 'dockview-react'
import { projectStorageKey } from '../../../utils/project/projectStorage/projectStorage'
import { pendingWorkspaceBrowserUrlKey } from '../../../modules/workspace/lib/workspaceBrowser/workspaceBrowser'
import { type WebsiteParams } from '../../WorkspacePage/WebsitePanel/WebsitePanel'
import { readWorkspaceLayout } from '../../WorkspacePage/utils/workspaceLayout'
import { closePanel } from '../../WorkspacePage/workspaceDockContext'
import { desktopBridge } from '../../../utils/host/host/host'
import { tabToClose } from '../../../modules/browser/lib/browserNewTab/browserNewTab'
import {
  alignPinnedTabs,
  keepPinnedTabsLeft,
} from '../../WorkspacePage/utils/alignPinnedTabs/alignPinnedTabs'
import type { MutableRefObject, RefObject } from 'react'

export const GLOBAL_WORKSPACE_ID = 'global'
export const GLOBAL_PREVIEW_PREFIX = `workspace-${GLOBAL_WORKSPACE_ID}-`
export const GLOBAL_LAYOUT_STORAGE_KEY = `agent-center-workspace-preview-v1:${GLOBAL_WORKSPACE_ID}`

type DockviewLayout = Parameters<DockviewApi['fromJSON']>[0]

type ClosedTab = {
  id: string
  title?: string
  params?: Record<string, unknown>
  groupId?: string
}

/** The dock and the layout bookkeeping every browser dock operation shares. */
export type BrowserDockRefs = {
  dock: MutableRefObject<DockviewApi | null>
  dockElement: RefObject<HTMLDivElement | null>
  layoutReady: MutableRefObject<boolean>
  applyingExternalLayout: MutableRefObject<boolean>
  lastLayoutJson: MutableRefObject<string | null>
  closedTabs: MutableRefObject<ClosedTab[]>
  closeRequestAt: MutableRefObject<number>
}

function focusBrowserDock(refs: BrowserDockRefs): void {
  const element = refs.dockElement.current
  if (element && !element.contains(document.activeElement))
    element.focus({ preventScroll: true })
}

/** Saves the layout locally and to the desktop host when it changed. */
export function saveBrowserLayout(props: { refs: BrowserDockRefs }): void {
  if (
    !props.refs.dock.current ||
    !props.refs.layoutReady.current ||
    props.refs.applyingExternalLayout.current
  )
    return
  const layout = props.refs.dock.current.toJSON()
  const serializedLayout = JSON.stringify(layout)
  if (serializedLayout === props.refs.lastLayoutJson.current) return
  props.refs.lastLayoutJson.current = serializedLayout
  const snapshot = { version: 1, layout }
  try {
    window.localStorage.setItem(GLOBAL_LAYOUT_STORAGE_KEY, JSON.stringify(snapshot))
  } catch {
    /* Keep the current layout. */
  }
  void Promise.resolve(
    desktopBridge()?.saveLayout(snapshot, {
      scope: 'workspace',
      workspaceId: GLOBAL_WORKSPACE_ID,
    }),
  ).catch(() => undefined)
}

/** Applies a layout saved by another window, unless it is the one already shown. */
export function applyExternalBrowserLayout(props: {
  refs: BrowserDockRefs
  value: unknown
}): void {
  if (!props.refs.dock.current || !props.refs.layoutReady.current) return
  const stored = readWorkspaceLayout({ value: props.value })
  if (!stored) return
  const incomingJson = JSON.stringify(stored.layout)
  if (
    incomingJson === props.refs.lastLayoutJson.current ||
    incomingJson === JSON.stringify(props.refs.dock.current.toJSON())
  ) {
    return
  }
  props.refs.applyingExternalLayout.current = true
  props.refs.lastLayoutJson.current = incomingJson
  try {
    props.refs.dock.current.fromJSON(stored.layout as unknown as DockviewLayout)
    try {
      window.localStorage.setItem(GLOBAL_LAYOUT_STORAGE_KEY, JSON.stringify(stored))
    } catch {
      /* Keep the live layout. */
    }
  } catch {
    /* Ignore incompatible layouts from another view. */
  } finally {
    props.refs.applyingExternalLayout.current = false
    window.dispatchEvent(new Event('workspace-preview-update'))
  }
}

export function focusAddressInput(props: {
  panel: IDockviewPanel
  attempt?: number
}): void {
  const attempt = props.attempt ?? 0
  const input = props.panel.view.content.element.querySelector<HTMLInputElement>(
    'input[aria-label="Content tab address"]',
  )
  if (!input) {
    if (attempt < 8) {
      requestAnimationFrame(() =>
        focusAddressInput({ panel: props.panel, attempt: attempt + 1 }),
      )
    }
    return
  }
  input.focus()
  input.select()
}

export type AddBrowserTab = (props: {
  id?: string
  groupId?: string
  url?: string
  title?: string
  focusAddress?: boolean
  /** Adds the tab without activating it. */
  inactive?: boolean
}) => void

/** Opens a website tab in a group (the active one by default), focusing its address when blank. */
export function addBrowserTab(
  props: { refs: BrowserDockRefs } & Parameters<AddBrowserTab>[0],
): void {
  if (!props.refs.dock.current || !props.refs.layoutReady.current) return
  const group = props.groupId
    ? props.refs.dock.current.groups.find((candidate) => candidate.id === props.groupId)
    : props.refs.dock.current.activeGroup
  const panel = props.refs.dock.current.addPanel({
    id: props.id ?? crypto.randomUUID(),
    component: 'website',
    tabComponent: 'websiteTab',
    title: props.title ?? 'New tab',
    params: { url: props.url ?? 'about:blank' },
    ...(group
      ? { position: { referenceGroup: group.id, direction: 'within' as const } }
      : {}),
    ...(props.inactive ? { inactive: true } : {}),
  })
  if (props.url || props.focusAddress === false) return
  requestAnimationFrame(() => focusAddressInput({ panel }))
}

/** Reopens the most recently closed tab where it was. */
export function reopenClosedBrowserTab(props: { refs: BrowserDockRefs }): void {
  if (!props.refs.dock.current || !props.refs.layoutReady.current) return
  const closed = props.refs.closedTabs.current.pop()
  if (!closed) return
  const existing = props.refs.dock.current.getPanel(closed.id)
  if (existing) {
    existing.api.setActive()
    return
  }
  const group = closed.groupId
    ? props.refs.dock.current.groups.find((candidate) => candidate.id === closed.groupId)
    : undefined
  const referenceGroup = group ?? props.refs.dock.current.activeGroup
  const panel = props.refs.dock.current.addPanel({
    id: closed.id,
    component: 'website',
    tabComponent: 'websiteTab',
    title: closed.title ?? 'New tab',
    ...(closed.params ? { params: closed.params } : { params: { url: 'about:blank' } }),
    ...(referenceGroup
      ? {
          position: {
            referenceGroup: referenceGroup.id,
            direction: 'within' as const,
          },
        }
      : {}),
  })
  panel.api.setActive()
  focusBrowserDock(props.refs)
}

/** Closes the active (or requested) tab unless it is pinned. */
export function closeActiveBrowserTab(props: {
  refs: BrowserDockRefs
  event?: Event
}): void {
  const now = Date.now()
  if (now - props.refs.closeRequestAt.current < 80) return
  props.refs.closeRequestAt.current = now
  const event = props.event
  const { panel } = tabToClose({
    dock: props.refs.dock.current,
    event,
    previewPrefix: GLOBAL_PREVIEW_PREFIX,
  })
  if (!panel) return
  const params = (panel.params ?? {}) as WebsiteParams
  if (params.pinned) return
  closePanel({ panel, workspaceId: GLOBAL_WORKSPACE_ID })
  focusBrowserDock(props.refs)
}

/** Opens a URL another page queued for the browser, once. */
export function openPendingBrowserUrl(props: { refs: BrowserDockRefs }): void {
  let pending: string | null = null
  try {
    pending = window.sessionStorage.getItem(
      projectStorageKey({ key: pendingWorkspaceBrowserUrlKey }),
    )
  } catch {
    return
  }
  if (!pending) return
  try {
    window.sessionStorage.removeItem(
      projectStorageKey({ key: pendingWorkspaceBrowserUrlKey }),
    )
  } catch {
    return
  }
  let url: URL
  try {
    url = new URL(pending)
  } catch {
    return
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return
  addBrowserTab({ refs: props.refs, url: url.href, title: url.hostname })
}

/** Pins or unpins a tab. */
function togglePinnedTab(props: { refs: BrowserDockRefs; panel: IDockviewPanel }): void {
  const params = (props.panel.params ?? {}) as { pinned?: boolean }
  props.panel.api.updateParameters({
    ...params,
    pinned: params.pinned === true ? undefined : true,
  })
  if (props.refs.dock.current) alignPinnedTabs({ api: props.refs.dock.current })
  saveBrowserLayout({ refs: props.refs })
}

/** The tab context menu: pin or unpin, and close unless pinned. */
export function browserTabMenuItems(props: {
  refs: BrowserDockRefs
  panel: IDockviewPanel
}): (BuiltInContextMenuItem | ReactContextMenuItemConfig)[] {
  const pinned = ((props.panel.params ?? {}) as { pinned?: boolean }).pinned === true
  return [
    {
      label: pinned ? 'Unpin tab' : 'Pin tab',
      action: () => togglePinnedTab({ refs: props.refs, panel: props.panel }),
    },
    'separator',
    {
      label: 'Close tab',
      action: () => closePanel({ panel: props.panel, workspaceId: GLOBAL_WORKSPACE_ID }),
      disabled: pinned,
    },
  ]
}

const addBlankTab = (api: DockviewApi) =>
  api.addPanel({
    id: crypto.randomUUID(),
    component: 'website',
    tabComponent: 'websiteTab',
    title: 'New tab',
    params: { url: 'about:blank' },
  })

/** Remembers a closed, unpinned tab so it can be reopened. */
function rememberClosedTab(props: {
  refs: BrowserDockRefs
  panel: IDockviewPanel
}): void {
  const { panel } = props
  try {
    const state = panel.toJSON()
    const params = (state.params ?? {}) as WebsiteParams
    if (!params.pinned && params.url && params.url !== 'about:blank') {
      let groupId: string | undefined
      try {
        groupId = panel.group?.id
      } catch {
        groupId = undefined
      }
      props.refs.closedTabs.current.push({
        id: state.id,
        ...(state.title ? { title: state.title } : {}),
        ...(state.params ? { params: state.params } : {}),
        ...(groupId ? { groupId } : {}),
      })
      if (props.refs.closedTabs.current.length > 25) props.refs.closedTabs.current.shift()
    }
  } catch {
    /* Ignore panels that cannot be serialized. */
  }
}

/** The saved layout: the desktop host's copy wins over this window's local one. */
async function loadBrowserLayout(): Promise<DockviewLayout | null> {
  let layout: DockviewLayout | null = null
  try {
    const local =
      window.localStorage.getItem(GLOBAL_LAYOUT_STORAGE_KEY) ??
      window.localStorage.getItem(projectStorageKey({ key: GLOBAL_LAYOUT_STORAGE_KEY }))
    const stored = local ? readWorkspaceLayout({ value: JSON.parse(local) }) : null
    layout = stored ? (stored.layout as unknown as DockviewLayout) : null
  } catch {
    /* Ignore invalid local data. */
  }
  try {
    const stored = readWorkspaceLayout({
      value: await desktopBridge()?.loadLayout({
        scope: 'workspace',
        workspaceId: GLOBAL_WORKSPACE_ID,
      }),
    })
    if (stored) layout = stored.layout as unknown as DockviewLayout
  } catch {
    /* Keep the local copy. */
  }
  return layout
}

/** Restores the saved layout, then keeps it saved and remembers closed tabs. */
export async function restoreBrowserLayout(props: {
  refs: BrowserDockRefs
  event: DockviewReadyEvent
}): Promise<void> {
  const { event, refs } = props
  const layout = await loadBrowserLayout()
  if (layout) {
    try {
      event.api.fromJSON(layout)
    } catch {
      event.api.clear()
    }
  }
  if (event.api.panels.length === 0) addBlankTab(event.api)
  keepPinnedTabsLeft({ api: event.api })
  event.api.onDidRemovePanel((panel) => {
    if (!refs.layoutReady.current) return
    rememberClosedTab({ refs, panel })
    if (event.api.panels.length === 0) {
      const fallback = addBlankTab(event.api)
      requestAnimationFrame(() => focusAddressInput({ panel: fallback }))
    }
  })
  event.api.onDidLayoutChange(() => {
    window.dispatchEvent(new Event('workspace-preview-update'))
    saveBrowserLayout({ refs })
  })
  refs.layoutReady.current = true
  openPendingBrowserUrl({ refs })
  saveBrowserLayout({ refs })
}
