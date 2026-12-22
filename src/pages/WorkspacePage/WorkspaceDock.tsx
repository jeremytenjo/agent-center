import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'
import { useContext, useEffect, useRef } from 'react'
import {
  DockviewReact,
  themeDark,
  type BuiltInContextMenuItem,
  type ReactContextMenuItemConfig,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanel,
  type IDockviewHeaderActionsProps,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import { PlusIcon } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { cn } from 'cn'
import { panelTabsClassName } from '@agent-center/components/ui/PanelTab/PanelTab'
import { useDockviewTabNavigation } from '@agent-center/utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { useDockTabCycle } from '@agent-center/utils/navigation/useDockTabCycle/useDockTabCycle'
import { getPersistablePreviewUrl, readWorkspaceLayout } from './utils/workspaceLayout'
import { pendingWorkspaceBrowserUrlKey } from '@agent-center/modules/workspace/lib/workspaceBrowser/workspaceBrowser'
import { mainPreviewFavorite } from './utils/mainPreviewFavorite'
import {
  AddWebsiteContext,
  MainPreviewFavoriteContext,
  WorkspaceIdentityContext,
  closePanel,
  previewIdFor,
} from './workspaceDockContext'
import { WebsitePanel, type WebsiteParams, WebsiteTab } from './WebsitePanel/WebsitePanel'
import {
  newTabGroup,
  tabToClose,
} from '@agent-center/modules/browser/lib/browserNewTab/browserNewTab'
import { FilePanel, FileTab } from './FilePanel/FilePanel'
import { desktopBridge } from '@agent-center/utils/host/host/host'

type DockviewLayout = Parameters<DockviewApi['fromJSON']>[0]
type ClosedTab = {
  id: string
  component: string
  tabComponent?: string
  title?: string
  params?: Record<string, unknown>
  renderer?: 'always' | 'onlyWhenVisible'
  groupId?: string
}
const components = { website: WebsitePanel, file: FilePanel }
const tabComponents = { websiteTab: WebsiteTab, fileTab: FileTab }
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

export function WorkspaceDock(props: {
  active?: boolean
  projectName: string
  projectUrl: string
  mainProjectUrl: string
  mainProjectName: string
  projectFavicon?: string
  /** The selected worktree's id, so the panel can control its dev server. */
  workspaceId?: string
  workspaceName?: string
  projectStarting?: boolean
  projectMessage?: string
  fileRequest?: { path: string; id: number } | null
  onFileRequestHandled?: (id: number) => void
}) {
  const dock = useRef<DockviewApi | null>(null)
  const active = useRef(props.active !== false)
  active.current = props.active !== false
  const dockElement = useRef<HTMLDivElement>(null)
  useDockTabCycle({ api: dock, container: dockElement })
  const layoutReady = useRef(false)
  const closedTabs = useRef<ClosedTab[]>([])
  const request = useRef(props.fileRequest)
  const handledRequest = useRef<number | null>(null)
  request.current = props.fileRequest
  const project = useRef({
    name: props.projectName,
    url: props.projectUrl,
    favicon: props.projectFavicon,
    starting: props.projectStarting === true,
    message: props.projectMessage,
    workspaceId: props.workspaceId,
    workspaceName: props.workspaceName,
  })
  useDockviewTabNavigation({ api: dock, container: dockElement })

  const syncProjectPanel = (): void => {
    const panel = dock.current?.getPanel('project')
    if (!panel) return
    panel.api.setTitle(project.current.name)
    panel.api.updateParameters({
      url: project.current.url,
      project: true,
      starting: project.current.starting,
      devMessage: project.current.message,
      workspaceId: project.current.workspaceId,
      workspaceName: project.current.workspaceName,
      ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
    })
  }

  useEffect(() => {
    openRequestedFile()
  }, [props.fileRequest])
  useEffect(() => {
    window.dispatchEvent(new Event('workspace-preview-update'))
    if (props.active !== false) openRequestedFile()
  }, [props.active])

  const openFile = (path: string, line?: number, column?: number): void => {
    if (!path || !dock.current || !layoutReady.current || !active.current) return
    const id = `file:${path}`
    const existing = dock.current.getPanel(id)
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
    dock.current.addPanel({
      id,
      component: 'file',
      tabComponent: 'fileTab',
      title: path.split('/').pop() ?? path,
      params: { path, line, column },
      renderer: 'always',
    })
  }
  function reopenClosedTab(): void {
    if (!active.current || !dock.current || !layoutReady.current) return
    const closed = closedTabs.current.pop()
    if (!closed) return
    const existing = dock.current.getPanel(closed.id)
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
      ? dock.current.groups.find((candidate) => candidate.id === closed.groupId)
      : undefined
    const referenceGroup = group ?? dock.current.activeGroup
    const panel = dock.current.addPanel({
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

  const openRequestedFile = (): void => {
    if (
      !layoutReady.current ||
      !active.current ||
      !request.current ||
      handledRequest.current === request.current.id
    )
      return
    handledRequest.current = request.current.id
    openFile(request.current.path)
    props.onFileRequestHandled?.(request.current.id)
  }

  useEffect(() => {
    project.current = {
      name: props.projectName,
      url: props.projectUrl,
      favicon: props.projectFavicon,
      starting: props.projectStarting === true,
      message: props.projectMessage,
      workspaceId: props.workspaceId,
      workspaceName: props.workspaceName,
    }
    syncProjectPanel()
  }, [
    props.projectName,
    props.projectUrl,
    props.projectFavicon,
    props.projectStarting,
    props.projectMessage,
    props.workspaceId,
    props.workspaceName,
  ])

  useEffect(() => {
    // Native previews float above the layout and block tab drop targets, so
    // they are hidden while a tab is dragged. Sash resizing leaves them
    // visible: hiding a preview for every resize fires visibilitychange in the
    // page and makes it reflow or re-fetch its content.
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

  // OAuth popups open as tabs next to the page that opened them, and close
  // with their page, like VS Code's integrated browser.
  useEffect(() => {
    const bridge = desktopBridge()
    const prefix = `workspace-${props.workspaceId ?? 'main'}-`
    const unsubscribePopup = bridge?.onPreviewPopupTab?.((request) => {
      if (!request.openerId.startsWith(prefix)) return
      const opener = dock.current?.getPanel(request.openerId.slice(prefix.length))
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
    // An agent's own tab opens in the workspace the user is looking at, so
    // they can watch it work; main adopts the view it already loaded.
    const unsubscribeAgentTab = bridge?.onPreviewAgentTab?.((request) => {
      if (!active.current) return
      let title = 'Agent tab'
      try {
        title = new URL(request.url).hostname || title
      } catch {
        /* Keep the default title. */
      }
      addWebsiteTab({ id: request.panelId, url: request.url, title })
    })
    const unsubscribeClosed = bridge?.onPreviewClosed?.((request) => {
      if (!request.id.startsWith(prefix)) return
      const panel = dock.current?.getPanel(request.id.slice(prefix.length))
      if (!panel || panel.view.contentComponent !== 'website') return
      panel.api.close()
      save()
    })
    return () => {
      unsubscribePopup?.()
      unsubscribeAgentTab?.()
      unsubscribeClosed?.()
    }
  }, [])

  useEffect(() => {
    return desktopBridge()?.onPreviewState((state) => {
      const prefix = `workspace-${props.workspaceId ?? 'main'}-`
      if (!state.id.startsWith(prefix)) return
      const panel = dock.current?.getPanel(state.id.slice(prefix.length))
      if (!panel || panel.view.contentComponent !== 'website') return
      const params = (panel.params ?? {}) as WebsiteParams
      const { url } = getPersistablePreviewUrl({
        url: state.url,
        loading: state.loading,
        project: params.project === true,
      })
      if (!url || url === params.url) return
      panel.api.updateParameters({ ...params, url })
      save()
    })
  }, [])

  useEffect(() => {
    const refresh = () => {
      if (!active.current) return
      const panel = dock.current?.activePanel
      if (!panel) return
      window.dispatchEvent(
        new CustomEvent('workspace-refresh-preview', {
          detail: previewIdFor({
            workspaceId: props.workspaceId ?? 'main',
            panelId: panel.id,
          }),
        }),
      )
    }
    const addWebsite = (event: Event) => {
      if (!active.current) return
      addWebsiteTab(
        newTabGroup({
          dock: dock.current,
          event,
          previewPrefix: previewIdFor({
            workspaceId: props.workspaceId ?? 'main',
            panelId: '',
          }),
        }),
      )
    }
    const openBrowserUrl = (event: Event) => {
      if (!active.current || !dock.current || !layoutReady.current) return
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
      addWebsiteTab({
        url: url.href,
        title: url.hostname,
        groupId: dock.current?.getPanel('project')?.api.group.id,
      })
      window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
    }
    const handleOpenFile = (event: Event) => {
      if (!active.current) return
      const detail = (event as CustomEvent<unknown>).detail
      if (typeof detail === 'string') {
        openFile(detail)
        return
      }
      if (
        detail &&
        typeof detail === 'object' &&
        typeof (detail as { path?: unknown }).path === 'string'
      ) {
        const file = detail as { path: string; line?: unknown; column?: unknown }
        openFile(
          file.path,
          typeof file.line === 'number' ? file.line : undefined,
          typeof file.column === 'number' ? file.column : undefined,
        )
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!active.current) return
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) return
      if (event.isComposing || event.repeat) return
      if (event.key.toLowerCase() !== 't') return
      event.preventDefault()
      event.stopPropagation()
      reopenClosedTab()
    }
    const closeActiveTab = (event: Event) => {
      if (!active.current) return
      const { panel } = tabToClose({
        dock: dock.current,
        event,
        previewPrefix: previewIdFor({
          workspaceId: props.workspaceId ?? 'main',
          panelId: '',
        }),
      })
      if (!panel) return
      const params = (panel.params ?? {}) as WebsiteParams
      if (params.project || params.pinned) return
      closePanel({ panel, workspaceId: props.workspaceId ?? 'main' })
    }
    window.addEventListener('workspace-refresh-focused-preview', refresh)
    window.addEventListener('workspace-add-website', addWebsite)
    window.addEventListener('workspace-open-browser-url', openBrowserUrl)
    window.addEventListener('workspace-open-file', handleOpenFile)
    window.addEventListener('workspace-close-active-website-tab', closeActiveTab)
    window.addEventListener('workspace-reopen-closed-tab', reopenClosedTab)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('workspace-refresh-focused-preview', refresh)
      window.removeEventListener('workspace-add-website', addWebsite)
      window.removeEventListener('workspace-open-browser-url', openBrowserUrl)
      window.removeEventListener('workspace-open-file', handleOpenFile)
      window.removeEventListener('workspace-close-active-website-tab', closeActiveTab)
      window.removeEventListener('workspace-reopen-closed-tab', reopenClosedTab)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [])

  const addWebsiteTab = (props: {
    id?: string
    groupId?: string
    url?: string
    title?: string
  }): void => {
    if (!dock.current || !layoutReady.current) return
    const panel = dock.current.addPanel({
      id: props.id ?? crypto.randomUUID(),
      component: 'website',
      tabComponent: 'websiteTab',
      title: props.title ?? 'New tab',
      params: { url: props.url ?? 'about:blank' },
      ...(props.groupId
        ? { position: { referenceGroup: props.groupId, direction: 'within' as const } }
        : {}),
    })
    if (props.url) return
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

  const save = (): void => {
    if (!dock.current || !layoutReady.current) return
    const snapshot = { version: 1, layout: dock.current.toJSON() }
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
          closePanel({
            panel: props.panel,
            workspaceId: project.current.workspaceId ?? 'main',
          }),
        disabled: props.panel.id === 'project' || pinned,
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
    addWebsiteTab({
      url: url.href,
      title: url.hostname,
      groupId: dock.current?.getPanel('project')?.api.group.id,
    })
  }

  const restore = (event: DockviewReadyEvent): void => {
    void (async () => {
      try {
        let layout: DockviewLayout | null = null
        try {
          const local = window.localStorage.getItem(
            projectStorageKey({
              key: `agent-center-workspace-preview-v1:${props.workspaceId ?? 'main'}`,
            }),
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
              workspaceId: props.workspaceId ?? 'main',
            }),
          })
          if (stored) layout = stored.layout as unknown as DockviewLayout
        } catch {
          /* Keep the local copy. */
        }
        if (layout) {
          // The stored project URL can name a port from a previous app run, so
          // rewrite it before the restored panel starts loading.
          const savedProject = (
            layout as { panels?: Record<string, { title?: string; params?: unknown }> }
          ).panels?.project
          if (savedProject) {
            const savedParams = (savedProject.params ?? {}) as WebsiteParams
            savedProject.title = project.current.name
            savedProject.params = {
              ...savedParams,
              url: project.current.url,
              project: true,
              ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
            }
          }
          try {
            event.api.fromJSON(layout)
          } catch {
            event.api.clear()
          }
        }
        if (!event.api.getPanel('project')) {
          event.api.addPanel({
            id: 'project',
            component: 'website',
            tabComponent: 'websiteTab',
            title: project.current.name,
            params: {
              url: project.current.url,
              project: true,
              ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
            },
          })
        }
        syncProjectPanel()
        event.api.onDidRemovePanel((panel) => {
          if (!layoutReady.current) return
          try {
            const state = panel.toJSON()
            if (state.id === 'project' || state.pinned) return
            let groupId: string | undefined
            try {
              groupId = panel.group?.id
            } catch {
              groupId = undefined
            }
            closedTabs.current.push({
              id: state.id,
              component:
                state.contentComponent ??
                (state.id.startsWith('file:') ? 'file' : 'website'),
              ...(state.tabComponent ? { tabComponent: state.tabComponent } : {}),
              ...(state.title ? { title: state.title } : {}),
              ...(state.params ? { params: state.params } : {}),
              ...(state.renderer ? { renderer: state.renderer } : {}),
              ...(groupId ? { groupId } : {}),
            })
            if (closedTabs.current.length > 25) closedTabs.current.shift()
          } catch {
            /* Ignore panels that cannot be serialized. */
          }
        })
        event.api.onDidLayoutChange(() => {
          window.dispatchEvent(new Event('workspace-preview-update'))
          save()
        })
        layoutReady.current = true
        openPendingBrowserUrl()
        openRequestedFile()
        save()
      } catch {
        // The workspace can close before the saved layout finishes loading.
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
        <WorkspaceIdentityContext.Provider value={props.workspaceId ?? 'main'}>
          <MainPreviewFavoriteContext.Provider
            value={
              mainPreviewFavorite({
                url: props.mainProjectUrl,
                title: `${props.mainProjectName} · Main`,
                favicon: props.projectFavicon,
              }).favorite
            }
          >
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
