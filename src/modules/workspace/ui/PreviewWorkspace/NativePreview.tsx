import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import {
  getBrowserProfilesSnapshot,
  loadBrowserProfiles,
  subscribeBrowserProfiles,
} from '../../../browser/lib/browserProfiles/browserProfiles'
import { desktopBridge } from '../../../../utils/host/host/host'
import { capturePreviewPoster } from './utils/capturePreviewPoster/capturePreviewPoster'
import { boundsOf, previewPlacement } from './utils/previewPlacement/previewPlacement'
import type { PreviewMetadata } from '../../../../utils/host/desktopBridgeTypes/desktopBridgeTypes'

/**
 * Opens the native view for a preview and keeps it placed over its element,
 * hidden behind a captured frame while a popup covers it.
 */
function useNativePreviewView(props: {
  id: string
  url: string
  retainOnUnmount?: boolean
  profileGeneration: number
  element: RefObject<HTMLDivElement | null>
  panelVisible: RefObject<boolean>
  currentUrl: RefObject<string>
  onMetadata: RefObject<((metadata: PreviewMetadata) => void) | undefined>
}) {
  const [poster, setPoster] = useState('')
  const posterRef = useRef('')
  const capturing = useRef(false)
  const captureGeneration = useRef(0)
  const overlayOpen = useRef(false)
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
      if (!disposed && metadata.id === props.id) props.onMetadata.current?.(metadata)
    })
    const unsubscribeState = bridge.onPreviewState?.((next) => {
      if (!disposed && next.id === props.id && next.url && next.url !== 'about:blank') {
        props.currentUrl.current = next.url
      }
    })
    const update = (): void => {
      frame = 0
      if (!props.element.current || disposed) return
      const { rect, previewVisible, handoff, hasOverlappingPopup } = previewPlacement({
        element: props.element.current,
        panelVisible: props.panelVisible.current,
      })
      overlayOpen.current = hasOverlappingPopup
      if (hasOverlappingPopup && posterRef.current) {
        sendBounds({
          id: props.id,
          bounds: boundsOf(rect),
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
          bounds: boundsOf(rect),
          visible: previewVisible,
          ...(handoff ? { handoff: true } : {}),
        })
        return
      }
      if (capturing.current) return
      if (!bridge.capturePreview) {
        sendBounds({
          id: props.id,
          bounds: boundsOf(rect),
          visible: false,
        })
        return
      }
      capturePreviewPoster({
        id: props.id,
        poster: {
          capturing,
          generation: captureGeneration,
          overlayOpen,
          poster: posterRef,
          setPoster,
        },
        capturePreview: bridge.capturePreview,
        isDisposed: () => disposed,
        onStillCovered: () => {
          sendBounds({ id: props.id, bounds: boundsOf(rect), visible: false })
          schedule()
        },
      })
    }
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    // StrictMode mounts twice in development; deferring the load lets the
    // discarded mount cancel before it opens a native view.
    const created = window.setTimeout(() => {
      void bridge
        .createPreview({ id: props.id, url: props.currentUrl.current })
        .then(() => {
          // Bounds sent before the view existed were dropped.
          lastSent = ''
          schedule()
        })
        .catch(() => undefined)
    }, 0)
    const observer = new ResizeObserver(schedule)
    if (props.element.current) observer.observe(props.element.current)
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
  }, [props.id, props.url, props.retainOnUnmount, props.profileGeneration])
  return { poster }
}

export function NativePreview(props: {
  id: string
  url: string
  visible?: boolean
  retainOnUnmount?: boolean
  onMetadata?: (metadata: PreviewMetadata) => void
}) {
  const element = useRef<HTMLDivElement>(null)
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
  const { poster } = useNativePreviewView({
    id: props.id,
    url: props.url,
    retainOnUnmount: props.retainOnUnmount,
    profileGeneration,
    element,
    panelVisible,
    currentUrl,
    onMetadata,
  })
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
