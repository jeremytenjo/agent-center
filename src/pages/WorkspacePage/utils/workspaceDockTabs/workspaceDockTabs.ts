import type {
  BuiltInContextMenuItem,
  DockviewApi,
  IDockviewPanel,
  ReactContextMenuItemConfig,
} from 'dockview-react'

import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { pendingWorkspaceBrowserUrlKey } from '../../../../modules/workspace/lib/workspaceBrowser/workspaceBrowser'
import { desktopBridge } from '../../../../utils/host/host/host'
import { closePanel } from '../../workspaceDockContext'
import type { ClosedTab } from '../workspaceDockTypes/workspaceDockTypes'
import { isMarkdownPath } from '../../FilePanel/utils/isMarkdownPath/isMarkdownPath'
import { alignPinnedTabs } from '../alignPinnedTabs/alignPinnedTabs'
import {
  revealFileLabel,
  revealWorkspaceFile,
} from '../revealWorkspaceFile/revealWorkspaceFile'

/** Opens a file tab, or brings an open one forward and reveals the line. */
export function openFilePanel(props: {
  api: DockviewApi
  path: string
  line?: number
  column?: number
}): void {
  const { path, line, column } = props
  const id = `file:${path}`
  const existing = props.api.getPanel(id)
  if (existing) {
    existing.api.setActive()
    if (line)
      window.dispatchEvent(
        new CustomEvent('workspace-reveal-file', {
          detail: { path, line, ...(column ? { column } : {}) },
        }),
      )
    return
  }
  props.api.addPanel({
    id,
    component: 'file',
    tabComponent: 'fileTab',
    title: path.split('/').pop() ?? path,
    params: { path, line, column },
    renderer: 'always',
  })
}

/** Reopens a closed tab in its old group, or the active one. */
export function restoreClosedTab(props: { api: DockviewApi; closed: ClosedTab }): void {
  const { closed } = props
  const existing = props.api.getPanel(closed.id)
  if (existing) {
    existing.api.setActive()
    return
  }
  const tabComponent =
    closed.tabComponent ??
    (closed.component === 'file'
      ? 'fileTab'
      : closed.component === 'website'
        ? 'websiteTab'
        : undefined)
  const params =
    closed.component === 'file' && closed.params
      ? { ...closed.params, dirty: false }
      : closed.params
  const group = closed.groupId
    ? props.api.groups.find((candidate) => candidate.id === closed.groupId)
    : undefined
  const referenceGroup = group ?? props.api.activeGroup
  const panel = props.api.addPanel({
    id: closed.id,
    component: closed.component,
    ...(tabComponent ? { tabComponent } : {}),
    title:
      closed.title ??
      (closed.component === 'file'
        ? closed.id.slice('file:'.length).split('/').pop()
        : 'New tab'),
    ...(params ? { params } : {}),
    ...(closed.renderer ? { renderer: closed.renderer } : {}),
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
}

/** Adds a website tab; a blank one gets its address field focused. */
export function addWebsitePanel(props: {
  api: DockviewApi
  id?: string
  groupId?: string
  url?: string
  title?: string
  inactive?: boolean
}): void {
  const panel = props.api.addPanel({
    id: props.id ?? crypto.randomUUID(),
    component: 'website',
    tabComponent: 'websiteTab',
    title: props.title ?? 'New tab',
    params: { url: props.url ?? 'about:blank' },
    ...(props.groupId
      ? { position: { referenceGroup: props.groupId, direction: 'within' as const } }
      : {}),
    ...(props.inactive ? { inactive: true } : {}),
  })
  if (props.url) return
  focusAddressInput(panel)
}

/** Focuses a new tab's address field once its content has rendered. */
function focusAddressInput(panel: IDockviewPanel): void {
  const focusAddress = (attempt = 0): void => {
    const input = panel.view.content.element.querySelector<HTMLInputElement>(
      'input[aria-label="Content tab address"]',
    )
    if (!input) {
      if (attempt < 8) requestAnimationFrame(() => focusAddress(attempt + 1))
      return
    }
    input.focus()
    input.select()
  }
  requestAnimationFrame(() => focusAddress())
}

/** Saves the workspace layout locally and, in the desktop app, to the host. */
export function saveWorkspaceLayout(props: {
  api: DockviewApi
  workspaceId?: string
}): void {
  const snapshot = { version: 1, layout: props.api.toJSON() }
  try {
    window.localStorage.setItem(
      projectStorageKey({
        key: `agent-center-workspace-preview-v1:${props.workspaceId ?? 'main'}`,
      }),
      JSON.stringify(snapshot),
    )
  } catch {
    /* Keep the current layout. */
  }
  void Promise.resolve(
    desktopBridge()?.saveLayout(snapshot, {
      scope: 'workspace',
      workspaceId: props.workspaceId ?? 'main',
    }),
  ).catch(() => undefined)
}

/** Takes the browser URL another view queued for this workspace, if it is a web URL. */
export function takePendingBrowserUrl(): URL | null {
  let pending: string | null = null
  try {
    pending = window.sessionStorage.getItem(
      projectStorageKey({ key: pendingWorkspaceBrowserUrlKey }),
    )
  } catch {
    return null
  }
  if (!pending) return null
  try {
    window.sessionStorage.removeItem(
      projectStorageKey({ key: pendingWorkspaceBrowserUrlKey }),
    )
  } catch {
    return null
  }
  let url: URL
  try {
    url = new URL(pending)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return url
}

/** Pins or unpins a tab and moves it so the pinned tabs stay at the left. */
export function togglePinned(props: { api: DockviewApi; panel: IDockviewPanel }): void {
  const params = (props.panel.params ?? {}) as { pinned?: boolean }
  props.panel.api.updateParameters({
    ...params,
    pinned: params.pinned === true ? undefined : true,
  })
  alignPinnedTabs({ api: props.api })
}

/** Switches a Markdown file tab between its rendered preview and its source. */
export function togglePreview(panel: IDockviewPanel): void {
  const params = (panel.params ?? {}) as { preview?: boolean }
  panel.api.updateParameters({
    ...params,
    preview: params.preview === true ? undefined : true,
  })
}

export function tabMenuItems(props: {
  panel: IDockviewPanel
  workspaceId: string
  togglePin: (props: { panel: IDockviewPanel }) => void
}): (BuiltInContextMenuItem | ReactContextMenuItemConfig)[] {
  const params = (props.panel.params ?? {}) as {
    pinned?: boolean
    path?: string
    preview?: boolean
  }
  const pinned = params.pinned === true
  const filePath =
    props.panel.id.startsWith('file:') && typeof params.path === 'string'
      ? params.path
      : null
  const markdown = filePath !== null && isMarkdownPath(filePath)
  const revealLabel = filePath === null ? null : revealFileLabel()
  return [
    ...(markdown
      ? [
          {
            label: params.preview === true ? 'Show source' : 'Show preview',
            action: () => togglePreview(props.panel),
          },
        ]
      : []),
    {
      label: pinned ? 'Unpin tab' : 'Pin tab',
      action: () => props.togglePin({ panel: props.panel }),
    },
    ...(filePath !== null && revealLabel
      ? [
          {
            label: revealLabel,
            action: () =>
              void revealWorkspaceFile({
                path: filePath,
                workspaceId: props.workspaceId,
              }).catch((error: unknown) => console.error(error)),
          },
        ]
      : []),
    'separator',
    {
      label: 'Close tab',
      action: () =>
        closePanel({
          panel: props.panel,
          workspaceId: props.workspaceId,
        }),
      disabled: props.panel.id === 'project' || pinned,
    },
  ]
}
