import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  getBrowserProfilesSnapshot,
  loadBrowserProfiles,
  subscribeBrowserProfiles,
} from '@agent-center/modules/browser/lib/browserProfiles/browserProfiles'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import type { PreviewMetadata } from '@agent-center/utils/host/desktopBridgeTypes/desktopBridgeTypes'

export function NativePreview(props: {
  id: string
  url: string
  visible?: boolean
  retainOnUnmount?: boolean
  onMetadata?: (metadata: PreviewMetadata) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const [poster, setPoster] = useState('')
  const posterRef = useRef('')
  const capturing = useRef(false)
  const captureGeneration = useRef(0)
  const overlayOpen = useRef(false)
  const onMetadata = useRef(props.onMetadata)
  onMetadata.current = props.onMetadata
  const panelVisible = useRef(props.visible !== false)
  const currentUrl = useRef(props.url)
  const previousPropUrl = useRef(props.url)
  if (previousPropUrl.current !== props.url) {
    previousPropUrl.current = props.url
    currentUrl.current = props.url
  }
  const profileGeneration = useSyncExternalStore(
    subscribeBrowserProfiles,
    getBrowserProfilesSnapshot,
    getBrowserProfilesSnapshot,
  ).generation
  useEffect(() => {
    void loadBrowserProfiles()
  }, [])
  // Apply a tab switch before the browser paints, so the native view is
  // measured in the same frame as dockview reveals the panel.
  useLayoutEffect(() => {
    panelVisible.current = props.visible !== false
    window.dispatchEvent(new Event('workspace-preview-update'))
  }, [props.visible])
  useEffect(() => {
    let disposed = false
    let frame = 0
    posterRef.current = ''
    capturing.current = false
    captureGeneration.current += 1
    overlayOpen.current = false
    setPoster('')
    const bridge = desktopBridge()
    if (!bridge) return
    // Layout changes anywhere in the app re-run `update`; only send the main
    // process what actually changed.
    let lastSent = ''
    const sendBounds = (next: Parameters<typeof bridge.setPreviewBounds>[0]): void => {
      const key = JSON.stringify(next)
      if (key === lastSent) return
      lastSent = key
      bridge.setPreviewBounds(next)
    }
    const unsubscribe = bridge.onPreviewMetadata?.((metadata) => {
      if (!disposed && metadata.id === props.id) onMetadata.current?.(metadata)
    })
    const unsubscribeState = bridge.onPreviewState?.((next) => {
      if (!disposed && next.id === props.id && next.url && next.url !== 'about:blank') {
        currentUrl.current = next.url
      }
    })
    const update = (): void => {
      frame = 0
      if (!element.current || disposed) return
      const rect = element.current.getBoundingClientRect()
      const previewVisible =
        panelVisible.current &&
        !document.body.hasAttribute('data-workspace-dragging') &&
        rect.width > 0 &&
        rect.height > 0 &&
        element.current.getClientRects().length > 0 &&
        getComputedStyle(element.current).visibility !== 'hidden'
      // Hidden because another tab of the same dock took its place (the dock
      // itself is still on screen), so the main process may keep the page
      // painted until the replacing tab's preview shows.
      const dockHost = element.current.closest('.dv-render-overlay')?.parentElement
      const handoff =
        !previewVisible &&
        !document.body.hasAttribute('data-workspace-dragging') &&
        dockHost != null &&
        dockHost.getClientRects().length > 0 &&
        getComputedStyle(dockHost).visibility !== 'hidden'
      const hasOverlappingPopup =
        previewVisible &&
        Array.from(
          document.querySelectorAll(
            '[role=dialog][data-state=open], [role=alertdialog][data-state=open], .dv-context-menu, [role=menu][data-state=open], [role=listbox][data-state=open]',
          ),
        ).some((popup) => {
          const bounds = popup.getBoundingClientRect()
          return (
            bounds.width > 0 &&
            bounds.height > 0 &&
            bounds.right > rect.left &&
            bounds.left < rect.right &&
            bounds.bottom > rect.top &&
            bounds.top < rect.bottom
          )
        })
      overlayOpen.current = hasOverlappingPopup
      if (hasOverlappingPopup && posterRef.current) {
        sendBounds({
          id: props.id,
          bounds: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
          visible: false,
        })
        return
      }
      if (!hasOverlappingPopup) {
        if (capturing.current) {
          capturing.current = false
          captureGeneration.current += 1
        }
        if (posterRef.current) {
          posterRef.current = ''
          setPoster('')
        }
        sendBounds({
          id: props.id,
          bounds: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
          visible: previewVisible,
          ...(handoff ? { handoff: true } : {}),
        })
        return
      }
      if (capturing.current) return
      if (!bridge.capturePreview) {
        sendBounds({
          id: props.id,
          bounds: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
          visible: false,
        })
        return
      }
      // Capture the native page before hiding the view. The frozen frame sits
      // under the React popup so the page does not flash to an empty panel.
      capturing.current = true
      const generation = ++captureGeneration.current
      void bridge
        .capturePreview(props.id)
        .then((data) => {
          if (
            disposed ||
            generation !== captureGeneration.current ||
            !overlayOpen.current ||
            !data
          )
            return
          posterRef.current = data
          setPoster(data)
        })
        .catch(() => undefined)
        .finally(() => {
          if (disposed || generation !== captureGeneration.current) return
          capturing.current = false
          if (overlayOpen.current) {
            sendBounds({
              id: props.id,
              bounds: {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
              },
              visible: false,
            })
            schedule()
          }
        })
    }
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    // StrictMode mounts twice in development; deferring the load lets the
    // discarded mount cancel before it opens a native view.
    const created = window.setTimeout(() => {
      void bridge
        .createPreview({ id: props.id, url: currentUrl.current })
        .then(() => {
          // Bounds sent before the view existed were dropped.
          lastSent = ''
          schedule()
        })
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
      unsubscribeState?.()
      window.clearTimeout(created)
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      mutations.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('workspace-preview-update', schedule)
      window.removeEventListener('scroll', schedule, true)
      if (props.retainOnUnmount) {
        bridge.setPreviewBounds({
          id: props.id,
          bounds: { x: 0, y: 0, width: 0, height: 0 },
          visible: false,
        })
      } else {
        bridge.removePreview(props.id)
      }
    }
  }, [props.id, props.url, props.retainOnUnmount, profileGeneration])
  return (
    <div ref={element} className='relative min-h-0 w-full flex-1'>
      {poster ? (
        <img
          src={poster}
          alt=''
          draggable={false}
          className='pointer-events-none absolute inset-0 size-full object-fill'
        />
      ) : null}
    </div>
  )
}
