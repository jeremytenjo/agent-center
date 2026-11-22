import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  EllipsisIcon,
  GlobeIcon,
  RefreshCwIcon,
  SearchIcon,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import { Input } from '../../components/ui/input'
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
import { websiteAddress } from './utils/websiteAddress'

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

export function WebsiteToolbar(props: { previewId: string; initialUrl: string }) {
  const bridge = window.agentCenterDesktop
  const [state, setState] = useState<PreviewState>({
    id: props.previewId,
    url: props.initialUrl,
    canGoBack: false,
    canGoForward: false,
    loading: false,
    devToolsOpen: false,
  })
  const [address, setAddress] = useState(props.initialUrl)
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
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const editing = useRef(false)
  const currentUrl = useRef(props.initialUrl)
  const addressInput = useRef<HTMLInputElement>(null)
  const findInput = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const history = useSyncExternalStore(
    subscribeBrowserHistory,
    getBrowserHistorySnapshot,
    getBrowserHistorySnapshot,
  )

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
      if (!editing.current) setAddress(next.url)
    })
  }, [bridge, props.previewId])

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
      const { url } = websiteAddress({ value: address })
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

  const historyQuery = queryDirty ? address.trim().toLowerCase() : ''
  const historyMatches = history
    .filter(
      (entry) =>
        !historyQuery ||
        `${entry.title} ${entry.url}`.toLowerCase().includes(historyQuery),
    )
    .slice(0, 8)
  const showHistory = suggestionsOpen && historyMatches.length > 0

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
            aria-autocomplete='list'
            aria-expanded={showHistory}
            aria-controls={showHistory ? 'browser-history-list' : undefined}
            aria-activedescendant={
              showHistory && activeSuggestion >= 0
                ? `browser-history-${activeSuggestion}`
                : undefined
            }
            value={address}
            spellCheck={false}
            onChange={(event) => {
              setAddress(event.target.value)
              setQueryDirty(true)
              setSuggestionsOpen(true)
              setActiveSuggestion(-1)
            }}
            onFocus={(event) => {
              editing.current = true
              event.currentTarget.select()
              setQueryDirty(false)
              setSuggestionsOpen(true)
              setActiveSuggestion(-1)
              void loadBrowserHistory()
            }}
            onBlur={() => {
              editing.current = false
              setAddress(state.url)
              setSuggestionsOpen(false)
              setActiveSuggestion(-1)
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                if (!historyMatches.length) return
                event.preventDefault()
                setSuggestionsOpen(true)
                setActiveSuggestion((current) => {
                  if (current < 0)
                    return event.key === 'ArrowDown' ? 0 : historyMatches.length - 1
                  return event.key === 'ArrowDown'
                    ? (current + 1) % historyMatches.length
                    : (current - 1 + historyMatches.length) % historyMatches.length
                })
                return
              }
              if (event.key === 'Enter') {
                event.preventDefault()
                if (showHistory && activeSuggestion >= 0) {
                  const entry = historyMatches[activeSuggestion]
                  if (entry) openHistoryEntry(entry)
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
                setAddress(state.url)
                event.currentTarget.blur()
              }
            }}
            className='h-7 w-full rounded-md bg-background/70 px-2 font-mono text-xs'
          />
          {showHistory ? (
            <div
              id='browser-history-list'
              role='listbox'
              data-state='open'
              aria-label='Browser history'
              className='absolute top-full right-0 left-0 z-50 mt-1 max-h-80 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-xl'
            >
              {!queryDirty ? (
                <p className='px-2 py-1 text-[11px] font-medium text-muted-foreground'>
                  Recents
                </p>
              ) : null}
              {historyMatches.map((entry, index) => (
                <button
                  key={entry.url}
                  id={`browser-history-${index}`}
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
            </div>
          ) : null}
        </div>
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
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label='Page menu'
              title='Page menu'
            >
              <EllipsisIcon className='size-3.5' />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='w-64'>
            <DropdownMenuItem
              onSelect={() => window.dispatchEvent(new Event('workspace-add-website'))}
            >
              New Tab
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => bridge?.zoomPreview?.(props.previewId, 'in')}
            >
              Zoom In
              <DropdownMenuShortcut>⇧⌘=</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => bridge?.zoomPreview?.(props.previewId, 'out')}
            >
              Zoom Out
              <DropdownMenuShortcut>⇧⌘-</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => bridge?.zoomPreview?.(props.previewId, 'reset')}
            >
              Reset Zoom
              <DropdownMenuShortcut>⌘0</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                setFindOpen(true)
              }}
            >
              Find in Page
              <DropdownMenuShortcut>⌘F</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled>
              Add to Chat
              <span className='ml-auto text-muted-foreground' aria-hidden='true'>
                ›
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={toggleEmulation}>
              Device Emulation
              {emulating ? <CheckIcon className='size-3.5' /> : null}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => bridge?.openPreviewExternal?.(props.previewId)}
            >
              Open in External Browser
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled>History</DropdownMenuItem>
            <DropdownMenuItem disabled>
              Add to Favorites
              <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled>Site Permissions</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setClearOpen(true)}>
              Clear Storage (Global)
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled>Browser Settings</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
      {error ? (
        <p role='alert' className='px-2 pb-1 text-xs text-destructive'>
          {error}
        </p>
      ) : null}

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
