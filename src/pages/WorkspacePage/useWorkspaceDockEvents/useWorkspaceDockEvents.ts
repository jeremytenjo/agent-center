import type { Ref, AddWebsiteTab } from '../utils/workspaceDockTypes/workspaceDockTypes'
import type { DockviewApi } from 'dockview-react'
import { useEffect, type RefObject } from 'react'
import { previewIdFor, closePanel } from '../workspaceDockContext'
import {
  isEventForOtherBrowser,
  isGlobalBrowserFocused,
  newTabGroup,
  tabToClose,
} from '../../../modules/browser/lib/browserNewTab/browserNewTab'
import type { WebsiteParams } from '../WebsitePanel/WebsitePanel'

/** The workspace's window events and shortcuts: refresh, new tab, open URL or file, close and reopen tabs. */
export function useWorkspaceDockEvents(props: {
  workspaceId?: string
  dock: Ref<DockviewApi | null>
  dockElement?: RefObject<HTMLDivElement | null>
  active: Ref<boolean>
  layoutReady: Ref<boolean>
  addWebsiteTab: AddWebsiteTab
  openFile: (path: string, line?: number, column?: number) => void
  reopenClosedTab: () => void
}) {
  const {
    dock,
    dockElement,
    active,
    layoutReady,
    addWebsiteTab,
    openFile,
    reopenClosedTab,
  } = props
  useEffect(() => {
    const previewPrefix = previewIdFor({
      workspaceId: props.workspaceId ?? 'main',
      panelId: '',
    })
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
      if (isEventForOtherBrowser({ event, previewPrefix })) return
      addWebsiteTab(
        newTabGroup({
          dock: dock.current,
          event,
          previewPrefix,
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
      if (isGlobalBrowserFocused()) return
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) return
      if (event.isComposing || event.repeat) return
      if (event.key.toLowerCase() !== 't') return
      event.preventDefault()
      event.stopPropagation()
      reopenClosedTab()
    }
    const closeActiveTab = (event: Event) => {
      if (!active.current) return
      if (isEventForOtherBrowser({ event, previewPrefix })) return
      const { panel } = tabToClose({
        dock: dock.current,
        event,
        previewPrefix,
      })
      if (!panel) return
      const params = (panel.params ?? {}) as WebsiteParams
      if (params.project || params.pinned) return
      closePanel({ panel, workspaceId: props.workspaceId ?? 'main' })
      if (isGlobalBrowserFocused()) dockElement?.current?.focus({ preventScroll: true })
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
}
