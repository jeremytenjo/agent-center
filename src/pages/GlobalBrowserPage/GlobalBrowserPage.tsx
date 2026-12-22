import { useContext, useEffect, useRef } from 'react'
import {
  DockviewReact,
  themeDark,
  type BuiltInContextMenuItem,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewHeaderActionsProps,
  type IDockviewPanel,
  type ReactContextMenuItemConfig,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import { PlusIcon } from 'lucide-react'

import { cn } from 'cn'
import { panelTabsClassName } from '@agent-center/components/ui/PanelTab/PanelTab'
import { Button } from '../../components/ui/button'
import { useDockTabCycle } from '@agent-center/utils/navigation/useDockTabCycle/useDockTabCycle'
import { useDockviewTabNavigation } from '@agent-center/utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'
import { pendingWorkspaceBrowserUrlKey } from '@agent-center/modules/workspace/lib/workspaceBrowser/workspaceBrowser'
import {
  WebsitePanel,
  WebsiteTab,
  type WebsiteParams,
} from '../WorkspacePage/WebsitePanel/WebsitePanel'
import {
  getPersistablePreviewUrl,
  readWorkspaceLayout,
} from '../WorkspacePage/utils/workspaceLayout'
import {
  AddWebsiteContext,
  MainPreviewFavoriteContext,
  WorkspaceIdentityContext,
  closePanel,
  previewIdFor,
} from '../WorkspacePage/workspaceDockContext'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import {
  newTabGroup,
  tabToClose,
} from '@agent-center/modules/browser/lib/browserNewTab/browserNewTab'

const GLOBAL_WORKSPACE_ID = 'global'
const GLOBAL_PREVIEW_PREFIX = `workspace-${GLOBAL_WORKSPACE_ID}-`
const GLOBAL_LAYOUT_STORAGE_KEY = `agent-center-workspace-preview-v1:${GLOBAL_WORKSPACE_ID}`

type DockviewLayout = Parameters<DockviewApi['fromJSON']>[0]

type ClosedTab = {
  id: string
  title?: string
  params?: Record<string, unknown>
  groupId?: string
}

const components = { website: WebsitePanel }
const tabComponents = { websiteTab: WebsiteTab }

function AddWebsiteAction(props: IDockviewHeaderActionsProps) {
  const open = useContext(AddWebsiteContext)
  return (
    <Button
      variant='ghost'
      size='icon-sm'
      className='mr-1.5'
      aria-label='Add website tab'
      title='Add website tab'
      onClick={() => open({ groupId: props.group.id })}
    >
      <PlusIcon />
    </Button>
  )
}

/**
 * Global Browser page in the Agent Center shell. Reuses the project browser's
 * Dockview, `WebsitePanel`, `WebsiteTab`, toolbar, favorites, and `NativePreview`
 * components, backed by the built-in Default browser profile.
 */
export function GlobalBrowserPage(props?: { embedded?: boolean }) {
  const embedded = props?.embedded === true
  const dock = useRef<DockviewApi | null>(null)
  const dockElement = useRef<HTMLDivElement>(null)
  const layoutReady = useRef(false)
  const applyingExternalLayout = useRef(false)
  const lastLayoutJson = useRef<string | null>(null)
  const closedTabs = useRef<ClosedTab[]>([])

  useDockTabCycle({ api: dock, container: dockElement })
  useDockviewTabNavigation({ api: dock, container: dockElement })

  const save = (): void => {
    if (!dock.current || !layoutReady.current || applyingExternalLayout.current) return
    const layout = dock.current.toJSON()
    const serializedLayout = JSON.stringify(layout)
    if (serializedLayout === lastLayoutJson.current) return
    lastLayoutJson.current = serializedLayout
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

  const applyExternalLayout = (props: { value: unknown }): void => {
    if (!dock.current || !layoutReady.current) return
    const stored = readWorkspaceLayout({ value: props.value })
    if (!stored) return
    const incomingJson = JSON.stringify(stored.layout)
    if (
      incomingJson === lastLayoutJson.current ||
      incomingJson === JSON.stringify(dock.current.toJSON())
    ) {
      return
    }
    applyingExternalLayout.current = true
    lastLayoutJson.current = incomingJson
    try {
      dock.current.fromJSON(stored.layout as unknown as DockviewLayout)
      try {
        window.localStorage.setItem(GLOBAL_LAYOUT_STORAGE_KEY, JSON.stringify(stored))
      } catch {
        /* Keep the live layout. */
      }
    } catch {
      /* Ignore incompatible layouts from another view. */
    } finally {
      applyingExternalLayout.current = false
      window.dispatchEvent(new Event('workspace-preview-update'))
    }
  }

  const focusAddressInput = (props: {
    panel: IDockviewPanel
    attempt?: number
  }): void => {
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

  const addWebsiteTab = (props: {
    id?: string
    groupId?: string
    url?: string
    title?: string
    focusAddress?: boolean
  }): void => {
    if (!dock.current || !layoutReady.current) return
    const group = props.groupId
      ? dock.current.groups.find((candidate) => candidate.id === props.groupId)
      : dock.current.activeGroup
    const panel = dock.current.addPanel({
      id: props.id ?? crypto.randomUUID(),
      component: 'website',
      tabComponent: 'websiteTab',
      title: props.title ?? 'New tab',
      params: { url: props.url ?? 'about:blank' },
      ...(group
        ? { position: { referenceGroup: group.id, direction: 'within' as const } }
        : {}),
    })
    if (props.url || props.focusAddress === false) return
    requestAnimationFrame(() => focusAddressInput({ panel }))
  }

  const reopenClosedTab = (): void => {
    if (!dock.current || !layoutReady.current) return
    const closed = closedTabs.current.pop()
    if (!closed) return
    const existing = dock.current.getPanel(closed.id)
    if (existing) {
      existing.api.setActive()
      return
    }
    const group = closed.groupId
      ? dock.current.groups.find((candidate) => candidate.id === closed.groupId)
      : undefined
    const referenceGroup = group ?? dock.current.activeGroup
    const panel = dock.current.addPanel({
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
  }

  const closeActiveTab = (event?: Event): void => {
    const { panel } = tabToClose({
      dock: dock.current,
      event,
      previewPrefix: GLOBAL_PREVIEW_PREFIX,
    })
    if (!panel) return
    const params = (panel.params ?? {}) as WebsiteParams
    if (params.pinned) return
    closePanel({ panel, workspaceId: GLOBAL_WORKSPACE_ID })
  }

  useEffect(() => {
    let sashDragging = false
    const updatePreview = (): void => {
      window.dispatchEvent(new Event('workspace-preview-update'))
    }
    const startTabDrag = (): void => {
      document.body.setAttribute('data-workspace-dragging', '')
      updatePreview()
    }
    const endTabDrag = (): void => {
      document.body.removeAttribute('data-workspace-dragging')
      updatePreview()
    }
    const pointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Element) || !event.target.closest('.dv-sash')) return
      sashDragging = true
      updatePreview()
    }
    const pointerEnd = (): void => {
      if (!sashDragging) return
      sashDragging = false
      updatePreview()
    }
    const dragStart = (event: DragEvent): void => {
      if (event.target instanceof Element && dockElement.current?.contains(event.target))
        startTabDrag()
    }
    document.addEventListener('dragstart', dragStart, true)
    document.addEventListener('dragend', endTabDrag, true)
    document.addEventListener('drop', endTabDrag, true)
    document.addEventListener('pointerdown', pointerDown, true)
    window.addEventListener('pointerup', pointerEnd, true)
    window.addEventListener('pointercancel', pointerEnd, true)
    window.addEventListener('blur', endTabDrag)
    return () => {
      endTabDrag()
      document.removeEventListener('dragstart', dragStart, true)
      document.removeEventListener('dragend', endTabDrag, true)
      document.removeEventListener('drop', endTabDrag, true)
      document.removeEventListener('pointerdown', pointerDown, true)
      window.removeEventListener('pointerup', pointerEnd, true)
      window.removeEventListener('pointercancel', pointerEnd, true)
      window.removeEventListener('blur', endTabDrag)
    }
  }, [])

  useEffect(() => {
    const bridge = desktopBridge()
    const unsubscribePopup = bridge?.onPreviewPopupTab?.((request) => {
      if (!request.openerId.startsWith(GLOBAL_PREVIEW_PREFIX)) return
      const opener = dock.current?.getPanel(
        request.openerId.slice(GLOBAL_PREVIEW_PREFIX.length),
      )
      let title = 'New tab'
      try {
        title = new URL(request.url).hostname || title
      } catch {
        /* Keep the default title. */
      }
      addWebsiteTab({
        id: request.panelId,
        url: request.url,
        title,
        groupId: opener?.api.group.id,
      })
    })
    const unsubscribeAgentTab = embedded
      ? undefined
      : bridge?.onPreviewAgentTab?.((request) => {
          let title = 'Agent tab'
          try {
            title = new URL(request.url).hostname || title
          } catch {
            /* Keep the default title. */
          }
          addWebsiteTab({ id: request.panelId, url: request.url, title })
        })
    const unsubscribeClosed = bridge?.onPreviewClosed?.((request) => {
      if (!request.id.startsWith(GLOBAL_PREVIEW_PREFIX)) return
      const panel = dock.current?.getPanel(request.id.slice(GLOBAL_PREVIEW_PREFIX.length))
      if (!panel || panel.view.contentComponent !== 'website') return
      panel.api.close()
      save()
    })
    const unsubscribeNewTab = embedded
      ? undefined
      : bridge?.onPreviewNewTabRequest?.((request) => {
          addWebsiteTab(
            newTabGroup({
              dock: dock.current,
              event: new CustomEvent('', { detail: { previewId: request?.id } }),
              previewPrefix: GLOBAL_PREVIEW_PREFIX,
            }),
          )
        })
    const unsubscribeCloseTab = embedded
      ? undefined
      : bridge?.onPreviewCloseTabRequest?.((request) => {
          closeActiveTab(new CustomEvent('', { detail: { previewId: request?.id } }))
        })
    const unsubscribeReopenTab = embedded
      ? undefined
      : bridge?.onPreviewReopenTab?.(() => {
          reopenClosedTab()
        })
    return () => {
      unsubscribePopup?.()
      unsubscribeAgentTab?.()
      unsubscribeClosed?.()
      unsubscribeNewTab?.()
      unsubscribeCloseTab?.()
      unsubscribeReopenTab?.()
    }
  }, [embedded])

  useEffect(() => {
    const unsubscribeDesktop = desktopBridge()?.onLayoutChanged?.((event) => {
      if (event.scope !== 'workspace' || event.workspaceId !== GLOBAL_WORKSPACE_ID) return
      applyExternalLayout({ value: event.layout })
    })
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== GLOBAL_LAYOUT_STORAGE_KEY || !event.newValue) return
      try {
        applyExternalLayout({ value: JSON.parse(event.newValue) })
      } catch {
        /* Ignore invalid local data. */
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      unsubscribeDesktop?.()
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  useEffect(() => {
    return desktopBridge()?.onPreviewState((state) => {
      if (!state.id.startsWith(GLOBAL_PREVIEW_PREFIX)) return
      const panel = dock.current?.getPanel(state.id.slice(GLOBAL_PREVIEW_PREFIX.length))
      if (!panel || panel.view.contentComponent !== 'website') return
      const params = (panel.params ?? {}) as WebsiteParams
      const { url } = getPersistablePreviewUrl({
        url: state.url,
        loading: state.loading,
        project: false,
      })
      if (!url || url === params.url) return
      panel.api.updateParameters({ ...params, url })
      save()
    })
  }, [])

  useEffect(() => {
    if (embedded) return
    const refresh = (): void => {
      const panel = dock.current?.activePanel
      if (!panel) return
      window.dispatchEvent(
        new CustomEvent('workspace-refresh-preview', {
          detail: previewIdFor({ workspaceId: GLOBAL_WORKSPACE_ID, panelId: panel.id }),
        }),
      )
    }
    const addWebsite = (event: Event): void =>
      addWebsiteTab(
        newTabGroup({ dock: dock.current, event, previewPrefix: GLOBAL_PREVIEW_PREFIX }),
      )
    const openBrowserUrl = (event: Event): void => {
      if (!dock.current || !layoutReady.current) return
      const detail = (event as CustomEvent<{ url?: unknown }>).detail
      if (!detail || typeof detail.url !== 'string') return
      let url: URL
      try {
        url = new URL(detail.url)
      } catch {
        return
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return
      event.preventDefault()
      addWebsiteTab({ url: url.href, title: url.hostname })
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.isComposing || event.repeat) return
      const key = event.key.toLowerCase()
      if (event.shiftKey && key === 't') {
        event.preventDefault()
        event.stopPropagation()
        reopenClosedTab()
        return
      }
      if (!event.shiftKey && key === 't') {
        event.preventDefault()
        event.stopPropagation()
        addWebsiteTab(
          newTabGroup({ dock: dock.current, previewPrefix: GLOBAL_PREVIEW_PREFIX }),
        )
        return
      }
      if (!event.shiftKey && key === 'w') {
        const panel = dock.current?.activePanel
        if (!panel || ((panel.params ?? {}) as WebsiteParams).pinned) return
        event.preventDefault()
        event.stopPropagation()
        closeActiveTab()
      }
    }
    window.addEventListener('workspace-refresh-focused-preview', refresh)
    window.addEventListener('workspace-add-website', addWebsite)
    window.addEventListener('workspace-open-browser-url', openBrowserUrl)
    window.addEventListener('workspace-close-active-website-tab', closeActiveTab)
    window.addEventListener('workspace-reopen-closed-tab', reopenClosedTab)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('workspace-refresh-focused-preview', refresh)
      window.removeEventListener('workspace-add-website', addWebsite)
      window.removeEventListener('workspace-open-browser-url', openBrowserUrl)
      window.removeEventListener('workspace-close-active-website-tab', closeActiveTab)
      window.removeEventListener('workspace-reopen-closed-tab', reopenClosedTab)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [embedded])

  const togglePin = (props: { panel: IDockviewPanel }): void => {
    const params = (props.panel.params ?? {}) as { pinned?: boolean }
    props.panel.api.updateParameters({
      ...params,
      pinned: params.pinned === true ? undefined : true,
    })
    save()
  }

  const tabMenuItems = (props: {
    panel: IDockviewPanel
  }): (BuiltInContextMenuItem | ReactContextMenuItemConfig)[] => {
    const pinned = ((props.panel.params ?? {}) as { pinned?: boolean }).pinned === true
    return [
      {
        label: pinned ? 'Unpin tab' : 'Pin tab',
        action: () => togglePin({ panel: props.panel }),
      },
      'separator',
      {
        label: 'Close tab',
        action: () =>
          closePanel({ panel: props.panel, workspaceId: GLOBAL_WORKSPACE_ID }),
        disabled: pinned,
      },
    ]
  }

  const openPendingBrowserUrl = (): void => {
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
    addWebsiteTab({ url: url.href, title: url.hostname })
  }

  const restore = (event: DockviewReadyEvent): void => {
    void (async () => {
      try {
        let layout: DockviewLayout | null = null
        try {
          const local =
            window.localStorage.getItem(GLOBAL_LAYOUT_STORAGE_KEY) ??
            window.localStorage.getItem(
              projectStorageKey({ key: GLOBAL_LAYOUT_STORAGE_KEY }),
            )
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
        if (layout) {
          try {
            event.api.fromJSON(layout)
          } catch {
            event.api.clear()
          }
        }
        if (event.api.panels.length === 0) {
          event.api.addPanel({
            id: crypto.randomUUID(),
            component: 'website',
            tabComponent: 'websiteTab',
            title: 'New tab',
            params: { url: 'about:blank' },
          })
        }
        event.api.onDidRemovePanel((panel) => {
          if (!layoutReady.current) return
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
              closedTabs.current.push({
                id: state.id,
                ...(state.title ? { title: state.title } : {}),
                ...(state.params ? { params: state.params } : {}),
                ...(groupId ? { groupId } : {}),
              })
              if (closedTabs.current.length > 25) closedTabs.current.shift()
            }
          } catch {
            /* Ignore panels that cannot be serialized. */
          }
          if (event.api.panels.length === 0) {
            const fallback = event.api.addPanel({
              id: crypto.randomUUID(),
              component: 'website',
              tabComponent: 'websiteTab',
              title: 'New tab',
              params: { url: 'about:blank' },
            })
            requestAnimationFrame(() => focusAddressInput({ panel: fallback }))
          }
        })
        event.api.onDidLayoutChange(() => {
          window.dispatchEvent(new Event('workspace-preview-update'))
          save()
        })
        layoutReady.current = true
        openPendingBrowserUrl()
        save()
      } catch {
        // The page can unmount before the saved layout finishes loading.
      }
    })()
  }

  const ready = (event: DockviewReadyEvent): void => {
    dock.current = event.api
    restore(event)
  }

  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <div ref={dockElement} className='min-h-0 flex-1'>
        <WorkspaceIdentityContext.Provider value={GLOBAL_WORKSPACE_ID}>
          <MainPreviewFavoriteContext.Provider value={null}>
            <AddWebsiteContext.Provider value={addWebsiteTab}>
              <DockviewReact
                className={cn('size-full', panelTabsClassName)}
                theme={themeDark}
                components={components}
                tabComponents={tabComponents}
                rightHeaderActionsComponent={AddWebsiteAction}
                getTabContextMenuItems={(params) => tabMenuItems({ panel: params.panel })}
                onReady={ready}
              />
            </AddWebsiteContext.Provider>
          </MainPreviewFavoriteContext.Provider>
        </WorkspaceIdentityContext.Provider>
      </div>
    </div>
  )
}
