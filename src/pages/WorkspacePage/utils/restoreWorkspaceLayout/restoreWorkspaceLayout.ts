import type {
  Ref,
  WorkspaceProjectPanel,
  ClosedTab,
  DockviewLayout,
} from '../workspaceDockTypes/workspaceDockTypes'
import type { DockviewReadyEvent } from 'dockview-react'
import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { readWorkspaceLayout } from '../workspaceLayout'
import { desktopBridge } from '../../../../utils/host/host/host'
import type { WebsiteParams } from '../../WebsitePanel/WebsitePanel'
import { keepPinnedTabsLeft } from '../alignPinnedTabs/alignPinnedTabs'

/** Loads the saved dock layout, repairs its project panel and reopens pending tabs and files. */
export function restoreWorkspaceLayout(
  props: {
    workspaceId?: string
    project: Ref<WorkspaceProjectPanel>
    syncProjectPanel: () => void
    layoutReady: Ref<boolean>
    closedTabs: Ref<ClosedTab[]>
    save: () => void
    openPendingBrowserUrl: () => void
    openRequestedFile: () => void
  },
  event: DockviewReadyEvent,
): void {
  const {
    project,
    syncProjectPanel,
    layoutReady,
    closedTabs,
    save,
    openPendingBrowserUrl,
    openRequestedFile,
  } = props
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
      keepPinnedTabsLeft({ api: event.api })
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
