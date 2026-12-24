import 'dockview-react/dist/styles/dockview.css'
import { useRef } from 'react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
} from 'dockview-react'
import { cn } from 'cn'
import { panelTabsClassName } from '../../components/ui/PanelTab/PanelTab'
import { useDockTabCycle } from '../../utils/navigation/useDockTabCycle/useDockTabCycle'
import { useDockviewTabNavigation } from '../../utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { WebsitePanel, WebsiteTab } from '../WorkspacePage/WebsitePanel/WebsitePanel'
import {
  AddWebsiteContext,
  MainPreviewFavoriteContext,
  WorkspaceIdentityContext,
} from '../WorkspacePage/workspaceDockContext'
import { AddWebsiteAction } from '../WorkspacePage/AddWebsiteAction/AddWebsiteAction'
import { useNativePreviewDragSync } from '../WorkspacePage/useNativePreviewDragSync/useNativePreviewDragSync'
import {
  GLOBAL_PREVIEW_PREFIX,
  GLOBAL_WORKSPACE_ID,
  addBrowserTab,
  browserTabMenuItems,
  restoreBrowserLayout,
  type AddBrowserTab,
  type BrowserDockRefs,
} from './globalBrowserDock/globalBrowserDock'
import {
  useBrowserBridgeEvents,
  useBrowserLayoutSync,
  useBrowserWindowEvents,
} from './useGlobalBrowserEvents/useGlobalBrowserEvents'

const components = { website: WebsitePanel }
const tabComponents = { websiteTab: WebsiteTab }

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
  const closedTabs = useRef<BrowserDockRefs['closedTabs']['current']>([])
  const closeRequestAt = useRef(0)

  useDockTabCycle({
    api: dock,
    container: dockElement,
    previewPrefix: GLOBAL_PREVIEW_PREFIX,
    onlyWhenFocused: embedded,
  })
  useDockviewTabNavigation({ api: dock, container: dockElement })
  const refs: BrowserDockRefs = {
    dock,
    dockElement,
    layoutReady,
    applyingExternalLayout,
    lastLayoutJson,
    closedTabs,
    closeRequestAt,
  }
  const addWebsiteTab: AddBrowserTab = (tab) => addBrowserTab({ refs, ...tab })

  useNativePreviewDragSync(dockElement)
  useBrowserBridgeEvents({ refs, embedded })
  useBrowserLayoutSync({ refs })
  useBrowserWindowEvents({ refs, embedded })

  const ready = (event: DockviewReadyEvent): void => {
    dock.current = event.api
    void restoreBrowserLayout({ refs, event }).catch(() => {
      // The page can unmount before the saved layout finishes loading.
    })
  }

  return (
    <div
      data-global-browser={embedded ? 'embedded' : 'standalone'}
      className='flex min-h-0 flex-1 flex-col'
    >
      <div ref={dockElement} tabIndex={-1} className='min-h-0 flex-1 outline-none'>
        <WorkspaceIdentityContext.Provider value={GLOBAL_WORKSPACE_ID}>
          <MainPreviewFavoriteContext.Provider value={null}>
            <AddWebsiteContext.Provider value={addWebsiteTab}>
              <DockviewReact
                className={cn('size-full', panelTabsClassName)}
                theme={themeDark}
                components={components}
                tabComponents={tabComponents}
                rightHeaderActionsComponent={AddWebsiteAction}
                getTabContextMenuItems={(params) =>
                  browserTabMenuItems({ refs, panel: params.panel })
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
