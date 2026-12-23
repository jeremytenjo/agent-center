import 'dockview-react/dist/styles/dockview.css'
import { projectStorageKey } from '../../utils/project/projectStorage/projectStorage'
import { useEffect, useRef } from 'react'
import {
  DockviewReact,
  themeDark,
  type BuiltInContextMenuItem,
  type ReactContextMenuItemConfig,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanel,
} from 'dockview-react'
import { cn } from 'cn'
import { panelTabsClassName } from '../../components/ui/PanelTab/PanelTab'
import { useDockviewTabNavigation } from '../../utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { useDockTabCycle } from '../../utils/navigation/useDockTabCycle/useDockTabCycle'
import { pendingWorkspaceBrowserUrlKey } from '../../modules/workspace/lib/workspaceBrowser/workspaceBrowser'
import { mainPreviewFavorite } from './utils/mainPreviewFavorite'
import {
  AddWebsiteContext,
  MainPreviewFavoriteContext,
  WorkspaceIdentityContext,
  closePanel,
} from './workspaceDockContext'
import { WebsitePanel, WebsiteTab } from './WebsitePanel/WebsitePanel'
import { FilePanel, FileTab } from './FilePanel/FilePanel'
import { desktopBridge } from '../../utils/host/host/host'
import type {
  ClosedTab,
  WorkspaceProjectPanel,
} from './utils/workspaceDockTypes/workspaceDockTypes'
import { restoreWorkspaceLayout } from './utils/restoreWorkspaceLayout/restoreWorkspaceLayout'
import { usePreviewBridgeTabs } from './usePreviewBridgeTabs/usePreviewBridgeTabs'
import { useWorkspaceDockEvents } from './useWorkspaceDockEvents/useWorkspaceDockEvents'
import { useNativePreviewDragSync } from './useNativePreviewDragSync/useNativePreviewDragSync'
import { AddWebsiteAction } from './AddWebsiteAction/AddWebsiteAction'
const components = { website: WebsitePanel, file: FilePanel }
const tabComponents = { websiteTab: WebsiteTab, fileTab: FileTab }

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
  const project = useRef<WorkspaceProjectPanel>({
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

  useNativePreviewDragSync(dockElement)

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

  usePreviewBridgeTabs({
    workspaceId: props.workspaceId,
    dock,
    active,
    addWebsiteTab,
    save,
  })
  useWorkspaceDockEvents({
    workspaceId: props.workspaceId,
    dock,
    active,
    layoutReady,
    addWebsiteTab,
    openFile,
    reopenClosedTab,
  })

  const restore = (event: DockviewReadyEvent): void =>
    restoreWorkspaceLayout(
      {
        workspaceId: props.workspaceId,
        project,
        syncProjectPanel,
        layoutReady,
        closedTabs,
        save,
        openPendingBrowserUrl,
        openRequestedFile,
      },
      event,
    )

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
