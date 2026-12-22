import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  EllipsisIcon,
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
import { loadBrowserHistory } from '@agent-center/modules/browser/lib/browserHistory/browserHistory'
import { cn } from 'cn'
import { SiteFavicon } from './SiteFavicon/SiteFavicon'
import { useWebsiteToolbar } from './useWebsiteToolbar/useWebsiteToolbar'

export type WebsiteToolbarProps = {
  previewId: string
  initialUrl: string
  mainFavoriteUrl?: string
}

export function WebsiteToolbar(props: WebsiteToolbarProps) {
  const websiteToolbar = useWebsiteToolbar(props)
  const {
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
  } = websiteToolbar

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
