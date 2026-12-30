import 'dockview-react/dist/styles/dockview.css'
import { useEffect, useRef, type RefObject } from 'react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanel,
} from 'dockview-react'
import { cn } from 'cn'
import { panelTabsClassName } from '../../components/ui/PanelTab/PanelTab'
import { useDockviewTabNavigation } from '../../utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { useDockTabCycle } from '../../utils/navigation/useDockTabCycle/useDockTabCycle'
import { mainPreviewFavorite } from './utils/mainPreviewFavorite'
import {
  AddWebsiteContext,
  MainPreviewFavoriteContext,
  WorkspaceIdentityContext,
  previewIdFor,
} from './workspaceDockContext'
import { WebsitePanel, WebsiteTab } from './WebsitePanel/WebsitePanel'
import { FilePanel, FileTab } from './FilePanel/FilePanel'
import type {
  ClosedTab,
  WorkspaceProjectPanel,
} from './utils/workspaceDockTypes/workspaceDockTypes'
import { restoreWorkspaceLayout } from './utils/restoreWorkspaceLayout/restoreWorkspaceLayout'
import { usePreviewBridgeTabs } from './usePreviewBridgeTabs/usePreviewBridgeTabs'
import { useWorkspaceDockEvents } from './useWorkspaceDockEvents/useWorkspaceDockEvents'
import { useNativePreviewDragSync } from './useNativePreviewDragSync/useNativePreviewDragSync'
import { AddWebsiteAction } from './AddWebsiteAction/AddWebsiteAction'
import {
  addWebsitePanel,
  togglePinned,
  openFilePanel,
  restoreClosedTab,
  saveWorkspaceLayout,
  tabMenuItems,
  takePendingBrowserUrl,
} from './utils/workspaceDockTabs/workspaceDockTabs'
const components = { website: WebsitePanel, file: FilePanel }
const tabComponents = { websiteTab: WebsiteTab, fileTab: FileTab }

type ProjectPanelProps = {
  projectName: string
  projectUrl: string
  projectFavicon?: string
  workspaceId?: string
  workspaceName?: string
  projectStarting?: boolean
  projectMessage?: string
}

function projectPanelFrom(props: ProjectPanelProps): WorkspaceProjectPanel {
  return {
    name: props.projectName,
    url: props.projectUrl,
    favicon: props.projectFavicon,
    starting: props.projectStarting === true,
    message: props.projectMessage,
    workspaceId: props.workspaceId,
    workspaceName: props.workspaceName,
  }
}

/** Keeps the project tab's title and parameters in step with the selected worktree. */
function useProjectPanel(
  props: ProjectPanelProps & { dock: RefObject<DockviewApi | null> },
) {
  const { dock } = props
  const project = useRef<WorkspaceProjectPanel>(projectPanelFrom(props))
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
    project.current = projectPanelFrom(props)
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
  return { project, syncProjectPanel }
}

/** Opens a requested file in the active workspace dock once layout is ready. */
function useRequestedFile(props: {
  active: RefObject<boolean>
  isActive: boolean
  layoutReady: RefObject<boolean>
  fileRequest?: { path: string; id: number } | null
  openFile: (path: string, line?: number, column?: number) => void
  onHandled?: (id: number) => void
}) {
  const request = useRef(props.fileRequest)
  const handledRequest = useRef<number | null>(null)
  request.current = props.fileRequest
  const openRequestedFile = (): void => {
    if (
      !props.layoutReady.current ||
      !props.active.current ||
      !request.current ||
      handledRequest.current === request.current.id
    )
      return
    handledRequest.current = request.current.id
    props.openFile(request.current.path)
    props.onHandled?.(request.current.id)
  }
  useEffect(() => {
    openRequestedFile()
  }, [props.fileRequest])
  useEffect(() => {
    window.dispatchEvent(new Event('workspace-preview-update'))
    if (props.isActive) openRequestedFile()
  }, [props.isActive])
  return openRequestedFile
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
  const workspaceId = props.workspaceId ?? 'main'
  useDockTabCycle({
    api: dock,
    container: dockElement,
    previewPrefix: previewIdFor({ workspaceId, panelId: '' }),
  })
  const layoutReady = useRef(false)
  const closedTabs = useRef<ClosedTab[]>([])
  const { project, syncProjectPanel } = useProjectPanel({ ...props, dock })
  useDockviewTabNavigation({ api: dock, container: dockElement })

  const openFile = (path: string, line?: number, column?: number): void => {
    if (!path || !dock.current || !layoutReady.current || !active.current) return
    openFilePanel({ api: dock.current, path, line, column })
  }
  const openRequestedFile = useRequestedFile({
    active,
    isActive: props.active !== false,
    layoutReady,
    fileRequest: props.fileRequest,
    openFile,
    onHandled: props.onFileRequestHandled,
  })
  function reopenClosedTab(): void {
    if (!active.current || !dock.current || !layoutReady.current) return
    const closed = closedTabs.current.pop()
    if (closed) restoreClosedTab({ api: dock.current, closed })
  }
  useNativePreviewDragSync(dockElement)

  const addWebsiteTab = (props: {
    id?: string
    groupId?: string
    url?: string
    title?: string
    inactive?: boolean
  }): void => {
    if (!dock.current || !layoutReady.current) return
    addWebsitePanel({ api: dock.current, ...props })
  }

  const save = (): void => {
    if (!dock.current || !layoutReady.current) return
    saveWorkspaceLayout({ api: dock.current, workspaceId: props.workspaceId })
  }

  const togglePin = (props: { panel: IDockviewPanel }): void => {
    if (dock.current) togglePinned({ api: dock.current, panel: props.panel })
    save()
  }

  const openPendingBrowserUrl = (): void => {
    const url = takePendingBrowserUrl()
    if (!url) return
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
    dockElement,
    active,
    layoutReady,
    addWebsiteTab,
    openFile,
    reopenClosedTab,
  })

  const ready = (event: DockviewReadyEvent): void => {
    dock.current = event.api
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
  }

  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <div ref={dockElement} tabIndex={-1} className='min-h-0 flex-1 outline-none'>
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
                getTabContextMenuItems={(params) =>
                  tabMenuItems({
                    panel: params.panel,
                    workspaceId: project.current.workspaceId ?? 'main',
                    togglePin,
                  })
                }
                onReady={ready}
              />
            </AddWebsiteContext.Provider>
          </MainPreviewFavoriteContext.Provider>
        </WorkspaceIdentityContext.Provider>
      </div>
    </div>
  )
}
