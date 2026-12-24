import {
  getBrowserHistorySnapshot,
  loadBrowserHistory,
  subscribeBrowserHistory,
  type BrowserHistoryEntry,
} from '../../../../modules/browser/lib/browserHistory/browserHistory'
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { isSearchSuggestionQuery } from '../../../../modules/browser/core/addressSuggestions/addressSuggestions'
import { isGlobalBrowserFocused } from '../../../../modules/browser/lib/browserNewTab/browserNewTab'
import { apiGet } from '../../../../utils/api/api/api'
import { browserAddress } from '../../utils/websiteAddress'
import type { desktopBridge } from '../../../../utils/host/host/host'

/** Search engine suggestions for the typed query, fetched after a short pause. */
function useRemoteSearchSuggestions(props: {
  typedQuery: string
  suggestionsOpen: boolean
  queryDirty: boolean
}) {
  const { typedQuery, suggestionsOpen, queryDirty } = props
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([])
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
  return searchSuggestions
}

/** Focuses the address field from the host's request or Command-L. */
function useAddressFocus(props: {
  bridge: ReturnType<typeof desktopBridge>
  previewId: string
  root: RefObject<HTMLDivElement | null>
  addressInput: RefObject<HTMLInputElement | null>
  resetSuggestions: () => void
}) {
  const { bridge, previewId, root, addressInput } = props
  const reset = useRef(props.resetSuggestions)
  reset.current = props.resetSuggestions
  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewFocusAddress?.((request) => {
      if (request.id !== previewId) return
      const input = addressInput.current
      if (!input) return
      input.focus()
      input.select()
      reset.current()
      void loadBrowserHistory()
    })
  }, [bridge, previewId])

  useEffect(() => {
    const focusAddress = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.key.toLowerCase() !== 'l') return
      const toolbar = root.current
      if (!toolbar?.offsetParent) return
      const inGlobalBrowser = Boolean(toolbar.closest('[data-global-browser]'))
      const embeddedGlobal = Boolean(toolbar.closest('[data-global-browser="embedded"]'))
      const globalFocused = isGlobalBrowserFocused()
      if (globalFocused && !inGlobalBrowser) return
      if (!globalFocused && embeddedGlobal) return
      const focused = document.activeElement
      const focusedPanel =
        focused instanceof Element ? focused.closest('[data-website-panel]') : null
      const ownPanel = toolbar.closest('[data-website-panel]')
      if (focusedPanel && ownPanel && focusedPanel !== ownPanel) return
      const input = addressInput.current
      if (!input) return
      event.preventDefault()
      input.focus()
      input.select()
      reset.current()
    }
    window.addEventListener('keydown', focusAddress)
    return () => window.removeEventListener('keydown', focusAddress)
  }, [])
}

/** The address field: typing, history and search suggestions, and navigating to what was chosen. */
export function useAddressBar(props: {
  bridge: ReturnType<typeof desktopBridge>
  previewId: string
  initialUrl: string
  root: RefObject<HTMLDivElement | null>
  setError: (error: string) => void
}) {
  const { bridge, root, setError } = props
  const [address, setAddress] = useState(
    props.initialUrl === 'about:blank' ? '' : props.initialUrl,
  )
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [queryDirty, setQueryDirty] = useState(false)
  const [typedQuery, setTypedQuery] = useState('')
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const historyOptionPrefix = `browser-history-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const historyListId = `${historyOptionPrefix}-list`
  const historyOptionId = (index: number) => `${historyOptionPrefix}-${index}`
  const editing = useRef(false)
  const addressInput = useRef<HTMLInputElement>(null)
  const inlineCompletion = useRef<{ value: string; url: string } | null>(null)
  const history = useSyncExternalStore(
    subscribeBrowserHistory,
    getBrowserHistorySnapshot,
    getBrowserHistorySnapshot,
  )
  useAddressFocus({
    bridge,
    previewId: props.previewId,
    root,
    addressInput,
    resetSuggestions: () => {
      setQueryDirty(false)
      setSuggestionsOpen(false)
      setActiveSuggestion(-1)
    },
  })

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

  const searchSuggestions = useRemoteSearchSuggestions({
    typedQuery,
    suggestionsOpen,
    queryDirty,
  })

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
  return {
    address,
    setAddress,
    editing,
    addressInput,
    inlineCompletion,
    history,
    showHistory,
    historyListId,
    activeSuggestion,
    setActiveSuggestion,
    historyOptionId,
    setTypedQuery,
    queryDirty,
    setQueryDirty,
    setSuggestionsOpen,
    countSuggestions,
    chooseSuggestion,
    navigate,
    historyMatches,
    openHistoryEntry,
    searchSuggestions,
    openSearchSuggestion,
  }
}
