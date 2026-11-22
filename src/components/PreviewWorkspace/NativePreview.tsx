import { useEffect, useRef } from 'react'
import type { BrowserHistoryEntry } from '../../lib/browserHistory'

declare global {
  interface Window {
    agentCenterDesktop?: {
      isMac: boolean
      isAlwaysOnTop: () => Promise<boolean>
      toggleAlwaysOnTop: () => Promise<boolean>
      loadLayout: (
        scope?: 'preview' | 'workspace' | 'sections' | 'terminal',
      ) => Promise<unknown>
      saveLayout: (
        layout: unknown,
        scope?: 'preview' | 'workspace' | 'sections' | 'terminal',
      ) => Promise<void>
      listProjects: () => Promise<{
        projects: { name: string; path: string; available: boolean; favicon?: string }[]
      }>
      openProject: (path: string) => Promise<void>
      createProject: () => Promise<unknown>
      showProjects: () => Promise<void>
      chooseProject: () => Promise<void>
      createPreview: (props: { id: string; url: string }) => Promise<void>
      loadBrowserHistory: () => Promise<{ entries: BrowserHistoryEntry[] }>
      showPreviewPageMenu: (id: string, position?: { x: number; y: number }) => void
      onPreviewMenuAction: (
        callback: (action: { id: string; action: string }) => void,
      ) => () => void
      recordBrowserHistory: (entry: BrowserHistoryEntry) => Promise<void>
      onPreviewMetadata: (callback: (metadata: PreviewMetadata) => void) => () => void
      onPreviewState: (callback: (state: PreviewState) => void) => () => void
      onPreviewFindRequest: (callback: (request: { id: string }) => void) => () => void
      onPreviewFocusAddress: (callback: (request: { id: string }) => void) => () => void
      onPreviewNewTabRequest: (callback: (request: { id: string }) => void) => () => void
      onPreviewCloseTabRequest: (
        callback: (request: { id: string }) => void,
      ) => () => void
      onPreviewReopenTab: (callback: () => void) => () => void
      onCloseActiveTab: (callback: () => void) => () => void
      onOpenNpmScriptsRequest: (callback: (request: { id: string }) => void) => () => void
      onOpenFileSearchRequest: (callback: () => void) => () => void
      navigatePreview: (id: string, url: string) => Promise<void>
      backPreview: (id: string) => void
      forwardPreview: (id: string) => void
      togglePreviewDevTools: (id: string) => void
      zoomPreview: (id: string, action: 'in' | 'out' | 'reset') => void
      findPreview: (id: string, text: string, forward: boolean, findNext: boolean) => void
      stopFindPreview: (id: string) => void
      emulatePreview: (id: string, width: number, height: number) => void
      disablePreviewEmulation: (id: string) => void
      openPreviewExternal: (id: string) => void
      clearPreviewStorage: (id: string) => Promise<void>
      setPreviewBounds: (props: {
        id: string
        bounds: { x: number; y: number; width: number; height: number }
        visible: boolean
      }) => void
      removePreview: (id: string) => void
      reloadPreview: (id: string) => void
    }
  }
}

export type PreviewMetadata = { id: string; title?: string; favicon?: string }
export type PreviewState = {
  id: string
  url: string
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
  devToolsOpen: boolean
}

export function NativePreview(props: {
  id: string
  url: string
  visible?: boolean
  onMetadata?: (metadata: PreviewMetadata) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const onMetadata = useRef(props.onMetadata)
  onMetadata.current = props.onMetadata
  const panelVisible = useRef(props.visible !== false)
  useEffect(() => {
    panelVisible.current = props.visible !== false
    window.dispatchEvent(new Event('workspace-preview-update'))
  }, [props.visible])
  useEffect(() => {
    let disposed = false
    let frame = 0
    const bridge = window.agentCenterDesktop
    if (!bridge) return
    const unsubscribe = bridge.onPreviewMetadata?.((metadata) => {
      if (!disposed && metadata.id === props.id) onMetadata.current?.(metadata)
    })
    const update = (): void => {
      frame = 0
      if (!element.current || disposed) return
      const rect = element.current.getBoundingClientRect()
      const visible =
        panelVisible.current &&
        !document.body.hasAttribute('data-workspace-dragging') &&
        rect.width > 0 &&
        rect.height > 0 &&
        element.current.getClientRects().length > 0 &&
        getComputedStyle(element.current).visibility !== 'hidden' &&
        !document.querySelector('[role=dialog][data-state=open]') &&
        !document.querySelector('.dv-context-menu') &&
        !document.querySelector('[role=menu][data-state=open]') &&
        !document.querySelector('[role=listbox][data-state=open]')
      bridge.setPreviewBounds({
        id: props.id,
        bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        visible,
      })
    }
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    // StrictMode mounts twice in development; deferring the load lets the
    // discarded mount cancel before it opens a native view.
    const created = window.setTimeout(() => {
      void bridge
        .createPreview({ id: props.id, url: props.url })
        .then(schedule)
        .catch(() => undefined)
    }, 0)
    const observer = new ResizeObserver(schedule)
    if (element.current) observer.observe(element.current)
    const mutations = new MutationObserver(schedule)
    mutations.observe(document.body, {
      attributes: true,
      childList: true,
      subtree: true,
      attributeFilter: ['class', 'style', 'hidden', 'data-state'],
    })
    window.addEventListener('resize', schedule)
    window.addEventListener('workspace-preview-update', schedule)
    window.addEventListener('scroll', schedule, true)
    return () => {
      disposed = true
      unsubscribe?.()
      window.clearTimeout(created)
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      mutations.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('workspace-preview-update', schedule)
      window.removeEventListener('scroll', schedule, true)
      bridge.removePreview(props.id)
    }
  }, [props.id, props.url])
  return <div ref={element} className='min-h-0 w-full flex-1' />
}
