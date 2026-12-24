import { SearchIcon } from 'lucide-react'
import { Input } from '../../../components/ui/input'
import { loadBrowserHistory } from '../../../modules/browser/lib/browserHistory/browserHistory'
import { cn } from 'cn'
import { SiteFavicon } from '../SiteFavicon/SiteFavicon'
import type { useWebsiteToolbar } from '../useWebsiteToolbar/useWebsiteToolbar'

const schemePrefix = (value: string): RegExp =>
  value.toLowerCase().startsWith('www.') ? /^https?:\/\//i : /^https?:\/\/(?:www\.)?/i

/** The history entry the typed address completes to, if the caret is at its end. */
function inlineCompletionFor(props: {
  value: string
  inputType?: string
  caretAtEnd: boolean
  history: { url: string }[]
}) {
  const { value } = props
  const match =
    value && !props.inputType?.startsWith('delete') && props.caretAtEnd
      ? props.history.find((entry) => {
          const candidate = entry.url.replace(schemePrefix(value), '')
          return (
            candidate.toLowerCase().startsWith(value.toLowerCase()) &&
            candidate.length > value.length
          )
        })
      : undefined
  const completion = match?.url.replace(schemePrefix(value), '')
  return { match, completion }
}

function AddressSuggestions(props: { toolbar: ReturnType<typeof useWebsiteToolbar> }) {
  const {
    addressInput,
    historyListId,
    activeSuggestion,
    historyOptionId,
    setSuggestionsOpen,
    setActiveSuggestion,
    countSuggestions,
    chooseSuggestion,
    queryDirty,
    historyMatches,
    openHistoryEntry,
    searchSuggestions,
    openSearchSuggestion,
  } = props.toolbar
  return (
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
        <p className='px-2 py-1 text-[11px] font-medium text-muted-foreground'>Recents</p>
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
              onMouseEnter={() => setActiveSuggestion(historyMatches.length + index)}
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
              <span className='min-w-0 flex-1 truncate text-sm'>{suggestion}</span>
              <span className='shrink-0 text-xs text-muted-foreground'>
                Google Search
              </span>
            </button>
          ))
        : null}
    </div>
  )
}

/** The address field with inline completion, history and search suggestions. */
export function AddressBar(props: { toolbar: ReturnType<typeof useWebsiteToolbar> }) {
  const {
    state,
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
  } = props.toolbar
  return (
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
          const { match, completion } = inlineCompletionFor({
            value,
            inputType,
            caretAtEnd: input.selectionStart === value.length,
            history,
          })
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
              if (current < 0) return event.key === 'ArrowDown' ? 0 : countSuggestions - 1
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
      {showHistory ? <AddressSuggestions toolbar={props.toolbar} /> : null}
    </div>
  )
}
