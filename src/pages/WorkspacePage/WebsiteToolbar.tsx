import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  EllipsisIcon,
  GlobeIcon,
  RefreshCwIcon,
  SearchIcon,
  StarIcon,
  WrenchIcon,
  XIcon,
} from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { SystemSignInDialog } from '../../components/SystemSignInDialog/SystemSignInDialog'
import type { PreviewState } from '../../components/PreviewWorkspace/NativePreview'
import {
  getBrowserHistorySnapshot,
  loadBrowserHistory,
  recordBrowserHistory,
  safeFavicon,
  subscribeBrowserHistory,
  type BrowserHistoryEntry,
} from '../../lib/browserHistory'
import { cn } from '../../lib/utils'
import {
  getBrowserFavoritesSnapshot,
  loadBrowserFavorites,
  setBrowserFavorite,
  subscribeBrowserFavorites,
} from '../../lib/browserFavorites'
import { isSearchSuggestionQuery } from '../../lib/addressSuggestions'
import { apiGet } from '../../utils/api'
import { browserAddress } from './utils/websiteAddress'

function SiteFavicon(props: { favicon?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [props.favicon])
  const source = safeFavicon(props.favicon)
  if (!source || failed)
    return (
      <GlobeIcon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
    )
  return (
    <img
      src={source}
      alt=''
      className='size-4 shrink-0 rounded-sm'
      onError={() => setFailed(true)}
    />
  )
}

export function WebsiteToolbar(props: {
  previewId: string
  initialUrl: string
  mainFavoriteUrl?: string
}) {
  const bridge = window.agentCenterDesktop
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
  const [signInOpen, setSignInOpen] = useState(false)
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
  const embeddedSignInBlocked = /^https:\/\/accounts\.google\.com\//i.test(state.url)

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
    const title = currentTitle && currentTitle !== hostname ? currentTitle : existing.title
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
    try {
      const { url } = browserAddress({
        value:
          inlineCompletion.current?.value === address
            ? inlineCompletion.current.url
            : address,
      })
      setError('')
      await bridge?.navigatePreview?.(props.previewId, url.href)
    } catch {
      setError('Enter a valid website address.')
    }
  }

  const runFind = (forward: boolean, findNext: boolean): void => {
    if (!findText) {
      bridge?.stopFindPreview?.(props.previewId)
      return
    }
    bridge?.findPreview?.(props.previewId, findText, forward, findNext)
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
      if (action.action === 'new-tab')
        window.dispatchEvent(new Event('workspace-add-website'))
      else if (action.action === 'find') setFindOpen(true)
      else if (action.action === 'device-emulation') toggleEmulation()
      else if (action.action === 'clear-storage') setClearOpen(true)
      else if (action.action === 'system-sign-in') setSignInOpen(true)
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

  return (
    <div ref={root} className='shrink-0 border-b border-border bg-muted/20'>
      <div className='flex h-9 items-center gap-1 px-2'>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Back'
          title='Back'
          disabled={!state.canGoBack}
          onClick={() => bridge?.backPreview?.(props.previewId)}
        >
          <ArrowLeftIcon className='size-3.5' />
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Forward'
          title='Forward'
          disabled={!state.canGoForward}
          onClick={() => bridge?.forwardPreview?.(props.previewId)}
        >
          <ArrowRightIcon className='size-3.5' />
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Reload'
          title='Reload'
          onClick={() => bridge?.reloadPreview?.(props.previewId)}
        >
          <RefreshCwIcon
            className={state.loading ? 'size-3.5 animate-spin' : 'size-3.5'}
          />
        </Button>
        <div className='relative min-w-0 flex-1'>
          <Input
            ref={addressInput}
            aria-label='Content tab address'
            role='combobox'
            aria-autocomplete='both'
            aria-haspopup='listbox'
            aria-expanded={showHistory}
            aria-controls={showHistory ? historyListId : undefined}
            aria-activedescendant={
              showHistory && activeSuggestion >= 0
                ? historyOptionId(activeSuggestion)
                : undefined
            }
            value={address}
            spellCheck={false}
            onChange={(event) => {
              const value = event.target.value
              const input = event.currentTarget
              const inputType = (event.nativeEvent as InputEvent).inputType
              const match =
                value &&
                !inputType?.startsWith('delete') &&
                input.selectionStart === value.length
                  ? history.find((entry) => {
                      const candidate = entry.url.replace(
                        value.toLowerCase().startsWith('www.')
                          ? /^https?:\/\//i
                          : /^https?:\/\/(?:www\.)?/i,
                        '',
                      )
                      return (
                        candidate.toLowerCase().startsWith(value.toLowerCase()) &&
                        candidate.length > value.length
                      )
                    })
                  : undefined
              const completion = match?.url.replace(
                value.toLowerCase().startsWith('www.')
                  ? /^https?:\/\//i
                  : /^https?:\/\/(?:www\.)?/i,
                '',
              )
              inlineCompletion.current =
                completion && match ? { value: completion, url: match.url } : null
              setAddress(completion ?? value)
              setTypedQuery(value)
              if (completion)
                requestAnimationFrame(() => {
                  if (document.activeElement === input)
                    input.setSelectionRange(value.length, completion.length)
                })
              setQueryDirty(true)
              setSuggestionsOpen(true)
              setActiveSuggestion(-1)
            }}
            onFocus={(event) => {
              editing.current = true
              event.currentTarget.select()
              setQueryDirty(false)
              setSuggestionsOpen(false)
              setActiveSuggestion(-1)
              void loadBrowserHistory()
            }}
            onBlur={(event) => {
              editing.current = false
              const next = event.relatedTarget
              if (
                next instanceof Node &&
                document.getElementById(historyListId)?.contains(next)
              ) {
                return
              }
              setAddress(state.url === 'about:blank' ? '' : state.url)
              setSuggestionsOpen(false)
              setActiveSuggestion(-1)
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'l') {
                event.preventDefault()
                event.currentTarget.select()
                setQueryDirty(false)
                setSuggestionsOpen(false)
                setActiveSuggestion(-1)
                return
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                if (!countSuggestions) return
                event.preventDefault()
                setSuggestionsOpen(true)
                setActiveSuggestion((current) => {
                  if (current < 0)
                    return event.key === 'ArrowDown' ? 0 : countSuggestions - 1
                  return event.key === 'ArrowDown'
                    ? (current + 1) % countSuggestions
                    : (current - 1 + countSuggestions) % countSuggestions
                })
                return
              }
              if (event.key === 'Enter') {
                event.preventDefault()
                if (showHistory && activeSuggestion >= 0) {
                  chooseSuggestion(activeSuggestion)
                  return
                }
                void navigate()
                return
              }
              if (event.key === 'Escape') {
                if (showHistory) {
                  event.preventDefault()
                  setSuggestionsOpen(false)
                  setActiveSuggestion(-1)
                  return
                }
                setAddress(state.url === 'about:blank' ? '' : state.url)
                event.currentTarget.blur()
              }
            }}
            className='h-7 w-full rounded-md bg-background/70 px-2 font-mono text-xs'
          />
          {showHistory ? (
            <div
              id={historyListId}
              role='listbox'
              data-state='open'
              aria-label='Address suggestions'
              aria-activedescendant={
                activeSuggestion >= 0 ? historyOptionId(activeSuggestion) : undefined
              }
              tabIndex={0}
              onFocus={() => {
                setActiveSuggestion((current) =>
                  current < 0 && countSuggestions > 0 ? 0 : current,
                )
              }}
              onBlur={(event) => {
                const next = event.relatedTarget
                if (next instanceof Node && event.currentTarget.contains(next)) {
                  return
                }
                setSuggestionsOpen(false)
                setActiveSuggestion(-1)
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                const count = countSuggestions
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  if (!count) return
                  event.preventDefault()
                  setActiveSuggestion((current) => {
                    if (current < 0) return event.key === 'ArrowDown' ? 0 : count - 1
                    return event.key === 'ArrowDown'
                      ? (current + 1) % count
                      : (current - 1 + count) % count
                  })
                  return
                }
                if (event.key === 'Home' || event.key === 'End') {
                  if (!count) return
                  event.preventDefault()
                  setActiveSuggestion(event.key === 'Home' ? 0 : count - 1)
                  return
                }
                if (event.key === 'Enter') {
                  event.preventDefault()
                  chooseSuggestion(activeSuggestion < 0 ? 0 : activeSuggestion)
                  return
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setSuggestionsOpen(false)
                  setActiveSuggestion(-1)
                  addressInput.current?.focus()
                }
              }}
              className='absolute top-full right-0 left-0 z-50 mt-1 max-h-80 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/40'
            >
              {!queryDirty ? (
                <p className='px-2 py-1 text-[11px] font-medium text-muted-foreground'>
                  Recents
                </p>
              ) : null}
              {historyMatches.map((entry, index) => (
                <button
                  key={entry.url}
                  id={historyOptionId(index)}
                  type='button'
                  role='option'
                  aria-selected={activeSuggestion === index}
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveSuggestion(index)}
                  onClick={() => openHistoryEntry(entry)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors',
                    activeSuggestion === index ? 'bg-muted' : 'hover:bg-muted/60',
                  )}
                >
                  <SiteFavicon favicon={entry.favicon} />
                  <span className='flex min-w-0 flex-1 items-baseline gap-2'>
                    <span className='max-w-[55%] shrink-0 truncate text-sm font-medium'>
                      {entry.title}
                    </span>
                    <span className='min-w-0 flex-1 truncate text-xs text-muted-foreground'>
                      {entry.url}
                    </span>
                  </span>
                </button>
              ))}
              {queryDirty
                ? searchSuggestions.map((suggestion, index) => (
                    <button
                      key={suggestion}
                      id={historyOptionId(historyMatches.length + index)}
                      type='button'
                      role='option'
                      aria-selected={activeSuggestion === historyMatches.length + index}
                      tabIndex={-1}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() =>
                        setActiveSuggestion(historyMatches.length + index)
                      }
                      onClick={() => openSearchSuggestion(suggestion)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors',
                        activeSuggestion === historyMatches.length + index
                          ? 'bg-muted'
                          : 'hover:bg-muted/60',
                      )}
                    >
                      <SearchIcon
                        aria-hidden='true'
                        className='size-4 shrink-0 text-muted-foreground'
                      />
                      <span className='min-w-0 flex-1 truncate text-sm'>
                        {suggestion}
                      </span>
                      <span className='shrink-0 text-xs text-muted-foreground'>
                        Google Search
                      </span>
                    </button>
                  ))
                : null}
            </div>
          ) : null}
        </div>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={
            mainFavorite
              ? 'Main preview is always a favorite'
              : favorite
                ? 'Remove from favorites'
                : 'Add to favorites'
          }
          title={
            mainFavorite
              ? 'Main preview is always a favorite'
              : favorite
                ? 'Remove from favorites'
                : 'Add to favorites'
          }
          aria-pressed={favorite}
          disabled={!canFavorite || mainFavorite}
          onClick={() => updateFavorite(!favorite)}
        >
          <StarIcon fill={favorite ? 'currentColor' : 'none'} />
        </Button>
        <Button
          type='button'
          variant={state.devToolsOpen ? 'secondary' : 'ghost'}
          size='icon-sm'
          aria-label='Developer tools'
          title='Developer tools (F12)'
          aria-pressed={state.devToolsOpen}
          onClick={() => bridge?.togglePreviewDevTools?.(props.previewId)}
        >
          <WrenchIcon className='size-3.5' />
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Page menu'
          title='Page menu'
          aria-haspopup='menu'
          onClick={() => bridge?.showPreviewPageMenu?.(props.previewId)}
        >
          <EllipsisIcon className='size-3.5' />
        </Button>
      </div>
      {emulating ? (
        <div className='flex items-center gap-2 border-t border-border px-2 py-1'>
          <span className='text-[11px] font-medium text-muted-foreground'>
            Responsive
          </span>
          <Input
            type='number'
            min={200}
            max={5000}
            aria-label='Emulated width'
            value={emulationWidth}
            onChange={(event) => setEmulationWidth(Number(event.target.value))}
            onBlur={() => setEmulationWidth(validEmulationWidth)}
            className='h-7 w-20 text-xs'
          />
          <span className='text-xs text-muted-foreground'>×</span>
          <Input
            type='number'
            min={200}
            max={5000}
            aria-label='Emulated height'
            value={emulationHeight}
            onChange={(event) => setEmulationHeight(Number(event.target.value))}
            onBlur={() => setEmulationHeight(validEmulationHeight)}
            className='h-7 w-20 text-xs'
          />
          <span className='text-[11px] text-muted-foreground'>px</span>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='ml-auto h-7'
            onClick={toggleEmulation}
          >
            Exit
          </Button>
        </div>
      ) : null}
      {findOpen ? (
        <div className='flex items-center gap-1 border-t border-border px-2 py-1'>
          <SearchIcon aria-hidden='true' className='size-3.5 text-muted-foreground' />
          <Input
            ref={findInput}
            aria-label='Find in page'
            placeholder='Find in page'
            value={findText}
            onChange={(event) => {
              setFindText(event.target.value)
              if (!event.target.value) bridge?.stopFindPreview?.(props.previewId)
              else bridge?.findPreview?.(props.previewId, event.target.value, true, false)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                runFind(!event.shiftKey, true)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                closeFind()
              }
            }}
            className='h-7 min-w-0 flex-1 text-xs'
          />
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label='Previous match'
            title='Previous match'
            onClick={() => runFind(false, true)}
          >
            <ChevronUpIcon className='size-3.5' />
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label='Next match'
            title='Next match'
            onClick={() => runFind(true, true)}
          >
            <ChevronDownIcon className='size-3.5' />
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label='Close find'
            title='Close find'
            onClick={closeFind}
          >
            <XIcon className='size-3.5' />
          </Button>
        </div>
      ) : null}
      {embeddedSignInBlocked && bridge?.listSignInBrowsers ? (
        <div className='flex items-center gap-2 px-2 pb-1 text-xs text-muted-foreground'>
          <span className='min-w-0 flex-1 truncate'>
            Google blocks sign-in inside embedded browsers.
          </span>
          <Button
            type='button'
            variant='outline'
            size='xs'
            className='shrink-0'
            onClick={() => setSignInOpen(true)}
          >
            Sign in with system browser
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role='alert' className='px-2 pb-1 text-xs text-destructive'>
          {error}
        </p>
      ) : null}

      <SystemSignInDialog
        previewId={props.previewId}
        open={signInOpen}
        onOpenChange={setSignInOpen}
      />
      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear this website's storage?</AlertDialogTitle>
            <AlertDialogDescription>
              This clears cookies and site storage for this website, including sign-ins.
              It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={clearStorage}>Clear storage</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
