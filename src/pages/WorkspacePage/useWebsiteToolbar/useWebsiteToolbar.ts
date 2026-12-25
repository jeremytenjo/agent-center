import { requestNewTab } from '../../../modules/browser/lib/browserNewTab/browserNewTab'
import { loadBrowserHistory } from '../../../modules/browser/lib/browserHistory/browserHistory'
import { loadBrowserFavorites } from '../../../modules/browser/lib/browserFavorites/browserFavorites'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { PreviewState } from '../../../utils/host/desktopBridgeTypes/desktopBridgeTypes'
import { desktopBridge } from '../../../utils/host/host/host'
import type { WebsiteToolbarProps } from '../WebsiteToolbar'
import { useAddressBar } from './useAddressBar/useAddressBar'
import { usePageFavorite } from './usePageFavorite/usePageFavorite'

/** Find in page and device emulation. */
function usePreviewTools(props: {
  bridge: ReturnType<typeof desktopBridge>
  previewId: string
  root: RefObject<HTMLDivElement | null>
}) {
  const { bridge, root } = props
  const [findOpen, setFindOpen] = useState(false)
  const [findText, setFindText] = useState('')
  const [emulating, setEmulating] = useState(false)
  const [emulationWidth, setEmulationWidth] = useState(400)
  const [emulationHeight, setEmulationHeight] = useState(900)
  const findInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewFindRequest?.((request) => {
      if (request.id === props.previewId) setFindOpen(true)
    })
  }, [bridge, props.previewId])

  useEffect(() => {
    if (!findOpen) return
    const frame = requestAnimationFrame(() => findInput.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [findOpen])

  useLayoutEffect(() => {
    if (!emulating) return
    const available = root.current?.nextElementSibling?.clientHeight
    if (!available) return
    setEmulationHeight((current) =>
      Math.abs(current - available) > 2 ? available : current,
    )
  }, [emulating, findOpen])

  const runFind = (forward: boolean, findNext: boolean): void => {
    if (findText) bridge?.findPreview?.(props.previewId, findText, forward, findNext)
    else bridge?.stopFindPreview?.(props.previewId)
  }

  const closeFind = (): void => {
    setFindOpen(false)
    bridge?.stopFindPreview?.(props.previewId)
  }

  const validEmulationWidth = Math.max(200, Math.min(5000, emulationWidth))
  const validEmulationHeight = Math.max(200, Math.min(5000, emulationHeight))

  useEffect(() => {
    if (!emulating) return
    bridge?.emulatePreview?.(props.previewId, validEmulationWidth, validEmulationHeight)
  }, [bridge, emulating, props.previewId, validEmulationWidth, validEmulationHeight])

  const toggleEmulation = (): void => {
    if (emulating) {
      setEmulating(false)
      bridge?.disablePreviewEmulation?.(props.previewId)
    } else {
      const available = root.current?.nextElementSibling?.clientHeight
      if (available && available >= 200) setEmulationHeight(available)
      setEmulating(true)
    }
  }
  return {
    findOpen,
    setFindOpen,
    findInput,
    findText,
    setFindText,
    runFind,
    closeFind,
    emulating,
    emulationWidth,
    setEmulationWidth,
    validEmulationWidth,
    emulationHeight,
    setEmulationHeight,
    validEmulationHeight,
    toggleEmulation,
  }
}

function formatToolbarError(message: string): string {
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

export function useWebsiteToolbar(props: WebsiteToolbarProps) {
  const bridge = desktopBridge()
  const [state, setState] = useState<PreviewState>({
    id: props.previewId,
    url: props.initialUrl,
    canGoBack: false,
    canGoForward: false,
    loading: false,
    devToolsOpen: false,
  })
  const [error, setRawError] = useState('')
  const setError = (message: string): void =>
    setRawError(message ? formatToolbarError(message) : '')
  const [clearOpen, setClearOpen] = useState(false)
  const [pageTitle, setPageTitle] = useState('')
  const [pageFavicon, setPageFavicon] = useState('')
  const currentUrl = useRef(props.initialUrl)
  const root = useRef<HTMLDivElement>(null)
  const addressBar = useAddressBar({
    bridge,
    previewId: props.previewId,
    initialUrl: props.initialUrl,
    root,
    setError,
  })
  const { editing, setAddress } = addressBar
  const tools = usePreviewTools({ bridge, previewId: props.previewId, root })
  const { setFindOpen, toggleEmulation } = tools
  const pageFavorite = usePageFavorite({
    url: state.url,
    mainFavoriteUrl: props.mainFavoriteUrl,
    pageTitle,
    pageFavicon,
    setError,
  })
  const { updateFavorite } = pageFavorite

  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewState?.((next) => {
      if (next.id !== props.previewId) return
      if (next.url !== currentUrl.current) {
        currentUrl.current = next.url
        setPageTitle('')
        setPageFavicon('')
        setRawError('')
      }
      setState(next)
      if (!editing.current) setAddress(next.url === 'about:blank' ? '' : next.url)
    })
  }, [bridge, props.previewId])

  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewMetadata?.((metadata) => {
      if (metadata.id !== props.previewId) return
      if (metadata.title?.trim()) {
        setPageTitle(metadata.title.trim())
        setRawError('')
      }
      if (metadata.favicon !== undefined) setPageFavicon(metadata.favicon)
    })
  }, [bridge, props.previewId])

  useEffect(() => {
    void loadBrowserHistory()
    void loadBrowserFavorites()
  }, [])

  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewMenuAction?.((action) => {
      if (action.id !== props.previewId) return
      if (action.action === 'new-tab') requestNewTab({ previewId: props.previewId })
      else if (action.action === 'find') setFindOpen(true)
      else if (action.action === 'device-emulation') toggleEmulation()
      else if (action.action === 'clear-storage') setClearOpen(true)
      else if (action.action === 'add-favorite') updateFavorite(true)
    })
  }, [bridge, props.previewId, toggleEmulation])

  const back = (): void => {
    setRawError('')
    bridge?.backPreview?.(props.previewId)
  }

  const forward = (): void => {
    setRawError('')
    bridge?.forwardPreview?.(props.previewId)
  }

  const reload = (): void => {
    setRawError('')
    bridge?.reloadPreview?.(props.previewId)
  }

  const clearStorage = (): void => {
    setClearOpen(false)
    setError('')
    void Promise.resolve(bridge?.clearPreviewStorage?.(props.previewId)).catch(
      (failure) => {
        setError(failure instanceof Error ? failure.message : String(failure))
      },
    )
  }
  return {
    ...addressBar,
    ...tools,
    ...pageFavorite,
    root,
    state,
    bridge,
    error,
    back,
    forward,
    reload,
    clearOpen,
    setClearOpen,
    clearStorage,
  }
}
