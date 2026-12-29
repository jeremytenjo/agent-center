import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject,
  type RefObject,
} from 'react'
import useSWR from 'swr'
import { PlayIcon, SearchIcon, SquareTerminalIcon, XIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { PinStateIcon } from '../../../../components/ui/PinStateIcon'
import { Input } from '../../../../components/ui/input'
import { cn } from 'cn'
import { apiGet } from '../../../../utils/api/api/api'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import {
  getNpmScriptRunsSnapshot,
  subscribeNpmScriptRuns,
} from '../../lib/npmScriptRuns/npmScriptRuns'
import {
  readPinnedScripts,
  readRecentScripts,
  recordRecentScript,
  sortNpmScripts,
  subscribeRecentScripts,
  writePinnedScripts,
  type NpmScript,
} from './utils/npmScriptOrder/npmScriptOrder'

function quoteShellArg(value: string): string {
  if (/^[A-Za-z0-9_./:@+-]+$/.test(value)) return value
  return `'${value.replace(/'/g, "'\\''")}'`
}

/** Pinned scripts, kept per project in local storage. */
function usePinnedScripts() {
  const [pinned, setPinned] = useState<Set<string>>(() => readPinnedScripts().pinned)
  useEffect(() => {
    writePinnedScripts({ pinned })
  }, [pinned])
  const togglePin = (name: string): void => {
    setPinned((current) => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }
  return { pinned, togglePin }
}

/** Recently selected scripts, kept per project in local storage and synced across views. */
function useRecentScripts() {
  const [recents, setRecents] = useState<string[]>(() => readRecentScripts().recents)
  useEffect(
    () =>
      subscribeRecentScripts({
        listener: () => setRecents(readRecentScripts().recents),
      }).unsubscribe,
    [],
  )
  const recordRecent = (name: string): void => {
    setRecents(recordRecentScript({ name }).recents)
  }
  return { recents, recordRecent }
}

/** Focuses the filter whenever the panel scrolls or switches into view. */
function useFocusWhenVisible(props: {
  panel: RefObject<HTMLDivElement | null>
  filter: RefObject<HTMLInputElement | null>
}) {
  const { panel, filter } = props
  useEffect(() => {
    const element = panel.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        requestAnimationFrame(() => {
          if (filter.current?.offsetParent) filter.current.focus({ preventScroll: true })
        })
      },
      { threshold: 0.2 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
}

export function WorkspaceNpmScripts(
  props: { onRun?: () => void; runOnSelect?: boolean } = {},
) {
  const workspaceId = useActiveWorkspaceId()
  const { data, error, isLoading } = useSWR<{ scripts: NpmScript[] }>(
    workspaceId
      ? `/api/project/npm-scripts?workspace=${encodeURIComponent(workspaceId)}`
      : null,
    (path: string) => apiGet<{ scripts: NpmScript[] }>({ path }),
  )
  const scripts = data?.scripts ?? []
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const { pinned, togglePin } = usePinnedScripts()
  const { recents, recordRecent } = useRecentScripts()
  const panel = useRef<HTMLDivElement>(null)
  const filter = useRef<HTMLInputElement>(null)
  const rowButtons = useRef<(HTMLButtonElement | null)[]>([])
  const runs = useSyncExternalStore(
    subscribeNpmScriptRuns,
    getNpmScriptRunsSnapshot,
    getNpmScriptRunsSnapshot,
  )
  const runningScripts = new Set(
    runs.filter((run) => run.workspaceId === workspaceId).map((run) => run.script),
  )
  const listId = `npm-script-list-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  const orderedScripts = useMemo(
    () => sortNpmScripts({ scripts, pinned, recents }).scripts,
    [scripts, pinned, recents],
  )
  const activeSelectedName =
    selectedName && orderedScripts.some((script) => script.name === selectedName)
      ? selectedName
      : (orderedScripts[0]?.name ?? null)

  useFocusWhenVisible({ panel, filter })

  const normalizedQuery = query.trim().toLowerCase()
  const visibleScripts = orderedScripts.filter(
    (script) =>
      !normalizedQuery ||
      `${script.name} ${script.command}`.toLowerCase().includes(normalizedQuery),
  )

  const run = (script: NpmScript): void => {
    setSelectedName(script.name)
    recordRecent(script.name)
    window.dispatchEvent(
      new CustomEvent('workspace-terminal-run', {
        detail: {
          title: script.name,
          command: `npm run ${quoteShellArg(script.name)}`,
          script: script.name,
        },
      }),
    )
    props.onRun?.()
  }

  return (
    <div ref={panel} className='flex h-full min-h-0 flex-col bg-background'>
      <div className='shrink-0 border-b border-border p-4'>
        <div className='min-w-0'>
          <h2 className='text-sm font-medium'>NPM scripts</h2>
          <p className='mt-1 text-xs text-muted-foreground'>
            Run a package script in a new terminal tab.
          </p>
        </div>
        <ScriptFilter
          filter={filter}
          query={query}
          setQuery={setQuery}
          listId={listId}
          onFirst={() => rowButtons.current[0]?.focus()}
          onLast={() => rowButtons.current[visibleScripts.length - 1]?.focus()}
          onEnter={() => {
            const target =
              visibleScripts.find((script) => script.name === activeSelectedName) ??
              visibleScripts[0]
            if (target) run(target)
          }}
        />
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto p-3'>
        {isLoading ? (
          <p className='p-2 text-xs text-muted-foreground'>Loading npm scripts…</p>
        ) : error ? (
          <ErrorMessage
            size='sm'
            message={error instanceof Error ? error.message : String(error)}
          />
        ) : scripts.length === 0 ? (
          <p className='p-2 text-xs text-muted-foreground'>
            No npm scripts found in package.json.
          </p>
        ) : visibleScripts.length === 0 ? (
          <p className='p-2 text-xs text-muted-foreground'>
            No scripts match “{query.trim()}”.
          </p>
        ) : (
          <ul id={listId} aria-label='NPM scripts' className='flex flex-col gap-1'>
            {visibleScripts.map((script, index) => (
              <ScriptRow
                key={script.name}
                script={script}
                index={index}
                count={visibleScripts.length}
                selected={script.name === activeSelectedName}
                isPinned={pinned.has(script.name)}
                isRunning={runningScripts.has(script.name)}
                runOnSelect={props.runOnSelect}
                rowButtons={rowButtons}
                filter={filter}
                setSelectedName={setSelectedName}
                run={run}
                togglePin={togglePin}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function ScriptFilter(props: {
  filter: RefObject<HTMLInputElement | null>
  query: string
  setQuery: (query: string) => void
  listId: string
  onFirst: () => void
  onLast: () => void
  onEnter: () => void
}) {
  const { filter, query, setQuery, listId } = props
  return (
    <div className='relative mt-3'>
      <SearchIcon
        aria-hidden='true'
        className='pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground'
      />
      <Input
        ref={filter}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder='Filter scripts'
        aria-label='Filter npm scripts'
        aria-controls={listId}
        spellCheck={false}
        className='h-8 pr-8 pl-8 text-xs'
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            props.onFirst()
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            props.onLast()
          } else if (event.key === 'Enter') {
            event.preventDefault()
            props.onEnter()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            if (query) setQuery('')
            else event.currentTarget.blur()
          }
        }}
      />
      {query ? (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Clear filter'
          title='Clear filter'
          onClick={() => {
            setQuery('')
            filter.current?.focus()
          }}
          className='absolute top-1/2 right-1 -translate-y-1/2'
        >
          <XIcon className='size-3.5' />
        </Button>
      ) : null}
    </div>
  )
}

function ScriptRow(props: {
  script: NpmScript
  index: number
  count: number
  selected: boolean
  isPinned: boolean
  isRunning: boolean
  runOnSelect?: boolean
  rowButtons: MutableRefObject<(HTMLButtonElement | null)[]>
  filter: RefObject<HTMLInputElement | null>
  setSelectedName: (name: string) => void
  run: (script: NpmScript) => void
  togglePin: (name: string) => void
}) {
  const { script, index, selected, isPinned, isRunning } = props
  const { rowButtons, filter, setSelectedName, run, togglePin } = props
  return (
    <li
      className={cn(
        'flex items-center gap-1 rounded-md border border-transparent transition-colors',
        selected ? 'border-border bg-muted' : 'hover:bg-muted/60',
      )}
    >
      <button
        ref={(node) => {
          rowButtons.current[index] = node
        }}
        type='button'
        aria-current={selected ? 'true' : undefined}
        aria-label={`${script.name}. ${script.command}. ${
          isRunning ? 'Running. Press Enter to open its terminal.' : 'Press Enter to run.'
        }`}
        onClick={(event) => {
          setSelectedName(script.name)
          if (props.runOnSelect || isRunning || event.detail === 0) run(script)
        }}
        onDoubleClick={() => run(script)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setSelectedName(script.name)
            run(script)
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            filter.current?.focus()
            return
          }
          if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault()
            const target = event.key === 'Home' ? 0 : props.count - 1
            rowButtons.current[target]?.focus()
            return
          }
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          const target = index + (event.key === 'ArrowDown' ? 1 : -1)
          if (target < 0) {
            filter.current?.focus()
            return
          }
          rowButtons.current[Math.max(0, Math.min(props.count - 1, target))]?.focus()
        }}
        className='flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
      >
        <span className='min-w-0 flex-1'>
          <span className='block truncate font-mono text-xs font-medium'>
            {script.name}
          </span>
          <span className='mt-0.5 flex min-w-0 items-center gap-2'>
            <span className='min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground'>
              {script.command}
            </span>
            {isRunning ? (
              <span
                role='status'
                className='flex shrink-0 items-center gap-1 text-[10px] font-medium text-success'
              >
                <span className='size-1.5 animate-pulse rounded-full bg-success' />
                Running
              </span>
            ) : null}
          </span>
        </span>
      </button>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        className='shrink-0'
        aria-label={isPinned ? `Unpin ${script.name}` : `Pin ${script.name}`}
        aria-pressed={isPinned}
        title={isPinned ? 'Unpin script' : 'Pin script'}
        onClick={() => togglePin(script.name)}
      >
        <PinStateIcon
          pinned={isPinned}
          className={cn(
            'size-3.5',
            isPinned ? 'text-foreground' : 'text-muted-foreground',
          )}
        />
      </Button>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        className='mr-1 shrink-0'
        aria-label={isRunning ? `Open ${script.name} terminal` : `Run ${script.name}`}
        title={isRunning ? 'Open running terminal' : `Run ${script.name}`}
        onClick={() => run(script)}
      >
        {isRunning ? (
          <SquareTerminalIcon className='size-3.5' />
        ) : (
          <PlayIcon className='size-3.5' />
        )}
      </Button>
    </li>
  )
}
