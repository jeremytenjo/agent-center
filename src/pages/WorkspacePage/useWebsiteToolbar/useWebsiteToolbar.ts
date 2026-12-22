import { requestNewTab } from '@agent-center/modules/browser/lib/browserNewTab/browserNewTab'
import {
  getBrowserHistorySnapshot,
  loadBrowserHistory,
  recordBrowserHistory,
  safeFavicon,
  subscribeBrowserHistory,
  type BrowserHistoryEntry,
} from '@agent-center/modules/browser/lib/browserHistory/browserHistory'
import {
  getBrowserFavoritesSnapshot,
  loadBrowserFavorites,
  setBrowserFavorite,
  subscribeBrowserFavorites,
} from '@agent-center/modules/browser/lib/browserFavorites/browserFavorites'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { PreviewState } from '@agent-center/utils/host/desktopBridgeTypes/desktopBridgeTypes'
import { isSearchSuggestionQuery } from '@agent-center/modules/browser/core/addressSuggestions/addressSuggestions'
import { apiGet } from '@agent-center/utils/api/api/api'
import { browserAddress } from '../utils/websiteAddress'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import type { WebsiteToolbarProps } from '../WebsiteToolbar'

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
  const [address, setAddress] = useState(
    props.initialUrl === 'about:blank' ? '' : props.initialUrl,
  )
  const [error, setError] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const [findText, setFindText] = useState('')
  const [emulating, setEmulating] = useState(false)
  const [emulationWidth, setEmulationWidth] = useState(400)
  const [emulationHeight, setEmulationHeight] = useState(900)
  const [clearOpen, setClearOpen] = useState(false)
  const [pageTitle, setPageTitle] = useState('')
  const [pageFavicon, setPageFavicon] = useState('')
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [queryDirty, setQueryDirty] = useState(false)
  const [typedQuery, setTypedQuery] = useState('')
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([])
  const historyOptionPrefix = `browser-history-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const historyListId = `${historyOptionPrefix}-list`
  const historyOptionId = (index: number) => `${historyOptionPrefix}-${index}`
  const editing = useRef(false)
  const currentUrl = useRef(props.initialUrl)
  const addressInput = useRef<HTMLInputElement>(null)
  const inlineCompletion = useRef<{ value: string; url: string } | null>(null)
  const findInput = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const history = useSyncExternalStore(
    subscribeBrowserHistory,
    getBrowserHistorySnapshot,
    getBrowserHistorySnapshot,
  )
  const favorites = useSyncExternalStore(
    subscribeBrowserFavorites,
    getBrowserFavoritesSnapshot,
    getBrowserFavoritesSnapshot,
  )
  const mainFavorite = state.url === props.mainFavoriteUrl
  const favorite = mainFavorite || favorites.some((entry) => entry.url === state.url)
  const canFavorite = /^https?:\/\//i.test(state.url)

  const updateFavorite = (value: boolean): void => {
    if (!canFavorite || mainFavorite) return
    void setBrowserFavorite({
      entry: {
        url: state.url,
        title: pageTitle,
        favicon: pageFavicon,
        visitedAt: Date.now(),
      },
      favorite: value,
    }).catch((failure: unknown) =>
      setError(failure instanceof Error ? failure.message : String(failure)),
    )
  }

  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewState?.((next) => {
      if (next.id !== props.previewId) return
      if (next.url !== currentUrl.current) {
        currentUrl.current = next.url
        setPageTitle('')
        setPageFavicon('')
      }
      setState(next)
      if (!editing.current) setAddress(next.url === 'about:blank' ? '' : next.url)
    })
  }, [bridge, props.previewId])

  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewFocusAddress?.((request) => {
      if (request.id !== props.previewId) return
      const input = addressInput.current
      if (!input) return
      input.focus()
      input.select()
      setQueryDirty(false)
      setSuggestionsOpen(false)
      setActiveSuggestion(-1)
      void loadBrowserHistory()
    })
  }, [bridge, props.previewId])

  useEffect(() => {
    const focusAddress = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.key.toLowerCase() !== 'l') return
      if (!root.current?.offsetParent) return
      const input = addressInput.current
      if (!input) return
      event.preventDefault()
      input.focus()
      input.select()
      setQueryDirty(false)
      setSuggestionsOpen(false)
      setActiveSuggestion(-1)
    }
    window.addEventListener('keydown', focusAddress)
    return () => window.removeEventListener('keydown', focusAddress)
  }, [])

  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewMetadata?.((metadata) => {
      if (metadata.id !== props.previewId) return
      if (metadata.title?.trim()) setPageTitle(metadata.title.trim())
      if (metadata.favicon !== undefined) setPageFavicon(metadata.favicon)
    })
  }, [bridge, props.previewId])

  useEffect(() => {
    void loadBrowserHistory()
    void loadBrowserFavorites()
  }, [])

  useEffect(() => {
    if (!/^https?:/i.test(state.url)) return
    recordBrowserHistory({
      url: state.url,
      title: pageTitle || undefined,
      favicon: pageFavicon || undefined,
    })
  }, [state.url, pageTitle, pageFavicon])

  useEffect(() => {
    if (mainFavorite || (!pageTitle && !pageFavicon)) return
    const existing = favorites.find((entry) => entry.url === state.url)
    if (!existing) return
    const hostname = new URL(existing.url).hostname
    const currentTitle = pageTitle.trim().slice(0, 500)
    const title =
      currentTitle && currentTitle !== hostname ? currentTitle : existing.title
    const favicon = safeFavicon(pageFavicon) ?? existing.favicon
    if (title === existing.title && favicon === existing.favicon) return
    void setBrowserFavorite({
      entry: { ...existing, title, favicon },
      favorite: true,
    }).catch(() => undefined)
  }, [state.url, pageTitle, pageFavicon, favorites, mainFavorite])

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

  const navigate = async (): Promise<void> => {
    setSuggestionsOpen(false)
    setActiveSuggestion(-1)
    const completion = inlineCompletion.current
    const value = completion?.value === address ? completion.url : address
    let url: URL
    try {
      url = browserAddress({ value }).url
    } catch {
      return setError('Enter a valid website address.')
    }
    setError('')
    await Promise.resolve(bridge?.navigatePreview?.(props.previewId, url.href)).catch(
      (failure) => setError(failure instanceof Error ? failure.message : String(failure)),
    )
  }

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

  const openHistoryEntry = (entry: BrowserHistoryEntry): void => {
    setSuggestionsOpen(false)
    setQueryDirty(false)
    setActiveSuggestion(-1)
    setAddress(entry.url)
    setError('')
    void Promise.resolve(bridge?.navigatePreview?.(props.previewId, entry.url)).catch(
      (failure) => {
        setError(failure instanceof Error ? failure.message : String(failure))
      },
    )
  }

  const openSearchSuggestion = (suggestion: string): void => {
    const url = new URL('https://www.google.com/search')
    url.searchParams.set('q', suggestion)
    setSuggestionsOpen(false)
    setQueryDirty(false)
    setActiveSuggestion(-1)
    setAddress(url.href)
    setError('')
    void Promise.resolve(bridge?.navigatePreview?.(props.previewId, url.href)).catch(
      (failure) => setError(failure instanceof Error ? failure.message : String(failure)),
    )
  }

  useEffect(() => {
    setSearchSuggestions([])
    if (
      !suggestionsOpen ||
      !queryDirty ||
      !isSearchSuggestionQuery({ value: typedQuery }).eligible
    )
      return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void apiGet<{ suggestions: string[] }>({
        path: `/api/browser/suggestions?q=${encodeURIComponent(typedQuery.trim())}`,
        signal: controller.signal,
      })
        .then((result) => {
          if (!controller.signal.aborted) setSearchSuggestions(result.suggestions)
        })
        .catch(() => undefined)
    }, 200)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [typedQuery, suggestionsOpen, queryDirty])

  const historyQuery = queryDirty ? typedQuery.trim().toLowerCase() : ''
  const historyMatches = history
    .filter(
      (entry) =>
        !historyQuery ||
        `${entry.title} ${entry.url}`.toLowerCase().includes(historyQuery),
    )
    .slice(0, 8)
  const countSuggestions =
    historyMatches.length + (queryDirty ? searchSuggestions.length : 0)
  const showHistory = suggestionsOpen && countSuggestions > 0
  const chooseSuggestion = (index: number): void => {
    const entry = historyMatches[index]
    if (entry) openHistoryEntry(entry)
    else {
      const suggestion = searchSuggestions[index - historyMatches.length]
      if (suggestion) openSearchSuggestion(suggestion)
    }
  }

  useEffect(() => {
    if (!showHistory || activeSuggestion < 0) return
    document
      .getElementById(`${historyOptionPrefix}-${activeSuggestion}`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [activeSuggestion, historyOptionPrefix, showHistory])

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
    root,
    state,
    bridge,
    addressInput,
    showHistory,
    historyListId,
    activeSuggestion,
    historyOptionId,
    address,
    history,
    inlineCompletion,
    setAddress,
    setTypedQuery,
    setQueryDirty,
    setSuggestionsOpen,
    setActiveSuggestion,
    editing,
    countSuggestions,
    chooseSuggestion,
    navigate,
    queryDirty,
    historyMatches,
    openHistoryEntry,
    searchSuggestions,
    openSearchSuggestion,
    mainFavorite,
    favorite,
    canFavorite,
    updateFavorite,
    emulating,
    emulationWidth,
    setEmulationWidth,
    validEmulationWidth,
    emulationHeight,
    setEmulationHeight,
    validEmulationHeight,
    toggleEmulation,
    findOpen,
    findInput,
    findText,
    setFindText,
    runFind,
    closeFind,
    error,
    clearOpen,
    setClearOpen,
    clearStorage,
  }
}
