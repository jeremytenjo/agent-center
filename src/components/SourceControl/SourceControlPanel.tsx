import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { PatchDiff } from '@pierre/diffs/react'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'

import { registerAgentCenterDiffThemes } from './pierreTheme'
import { BinaryView, type BinarySide } from './BinaryView'
import type { ProjectMedia } from '../../lib/projectMedia/projectMedia'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  GitBranchIcon,
  PlusIcon,
  RefreshCwIcon,
  SparklesIcon,
  Undo2Icon,
  UploadIcon,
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
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Input } from '../ui/input'
import { apiGet, apiPost, apiUrl } from '../../utils/api'
import { cn } from '../../lib/utils'

type SourceControlFile = {
  path: string
  status: string
  untracked: boolean
  staged: boolean
  unstaged: boolean
}

type SourceControlStatus = {
  isRepo: boolean
  branch: string
  upstream: string | null
  ahead: number
  behind: number
  files: SourceControlFile[]
  changedFiles: number
  commits: {
    hash: string
    shortHash: string
    subject: string
    author: string
    timestamp: number
  }[]
}

type Feedback = { kind: 'success' | 'error' | 'info'; text: string }
type Busy = 'status' | 'generate' | 'commit' | 'push' | 'discard' | 'branch' | null
type OpenDiff = {
  path: string
  diff: string
  truncated: boolean
  binary: boolean
  media: ProjectMedia | null
  workingAvailable: boolean
  headAvailable: boolean
}

function diffName(path: string): string {
  return path.split('/').pop() ?? path
}

registerAgentCenterDiffThemes()

const statusTone = (letter: string): string => {
  if (letter === 'D') return 'text-destructive'
  if (letter === 'A' || letter === 'U') return 'text-success'
  return 'text-foreground'
}

function DiffView(props: {
  path: string
  diff: string
  truncated: boolean
  binary: boolean
  media: ProjectMedia | null
  workingAvailable: boolean
  headAvailable: boolean
  mediaUrl: (side: BinarySide) => string
}) {
  const [layout, setLayout] = useState<'unified' | 'split'>('unified')
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains('dark'),
  )
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains('dark')),
    )
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
    return () => observer.disconnect()
  }, [])
  if (props.binary)
    return (
      <BinaryView
        path={props.path}
        media={props.media}
        workingAvailable={props.workingAvailable}
        headAvailable={props.headAvailable}
        mediaUrl={props.mediaUrl}
      />
    )
  if (!props.diff)
    return (
      <p className='text-sm text-muted-foreground'>
        No textual diff is available for this file.
      </p>
    )
  if (props.truncated)
    return (
      <div className='flex min-h-0 flex-1 flex-col gap-2'>
        <p role='status' className='text-sm text-warning'>
          This diff is truncated; only the first 500,000 characters are shown.
        </p>
        <pre className='min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/20 p-3 font-mono text-xs'>
          {props.diff}
        </pre>
      </div>
    )
  if (!/^@@ /m.test(props.diff))
    return (
      <pre className='overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground'>
        {props.diff}
      </pre>
    )
  return (
    <div className='flex min-h-0 flex-1 flex-col gap-2'>
      <div className='flex justify-end gap-1' role='group' aria-label='Diff layout'>
        <Button
          size='sm'
          variant={layout === 'unified' ? 'secondary' : 'ghost'}
          aria-pressed={layout === 'unified'}
          onClick={() => setLayout('unified')}
        >
          Unified
        </Button>
        <Button
          size='sm'
          variant={layout === 'split' ? 'secondary' : 'ghost'}
          aria-pressed={layout === 'split'}
          onClick={() => setLayout('split')}
        >
          Side by side
        </Button>
      </div>
      <div className='min-h-0 min-w-0 flex-1 overflow-auto rounded-lg border border-border'>
        <PatchDiff
          patch={props.diff}
          options={{
            diffStyle: layout,
            theme: { dark: 'agent-center-dark', light: 'agent-center-light' },
            themeType: dark ? 'dark' : 'light',
            disableFileHeader: true,
            overflow: 'scroll',
          }}
        />
      </div>
    </div>
  )
}

export function SourceControlPanel(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  basePath?: string
  inline?: boolean
}) {
  const messageId = useId()
  const [status, setStatus] = useState<SourceControlStatus | null>(null)
  const [message, setMessage] = useState('')
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const basePath = props.basePath ?? '/api/source-control'
  const workspaceId = useActiveWorkspaceId()
  const sourcePath = useCallback(
    (path: string): string => {
      const fullPath = `${basePath}${path}`
      return props.basePath ? fullPath : scopedProjectPath(fullPath, workspaceId)
    },
    [basePath, props.basePath, workspaceId],
  )
  const [diffTabs, setDiffTabs] = useState<OpenDiff[]>([])
  const [activeDiffPath, setActiveDiffPath] = useState<string | null>(null)
  const [diffHeight, setDiffHeight] = useState<number | null>(null)
  const draggedTab = useRef<string | null>(null)
  const [branchOpen, setBranchOpen] = useState(false)
  const [branches, setBranches] = useState<{
    current: string
    branches: string[]
  } | null>(null)
  const [branchQuery, setBranchQuery] = useState('')
  const branchSearchRef = useRef<HTMLInputElement>(null)
  const branchListRef = useRef<HTMLDivElement>(null)
  const [newBranch, setNewBranch] = useState('')
  const [newBranchOpen, setNewBranchOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)

  const loadStatus = useCallback(async (): Promise<void> => {
    setBusy((current) => current ?? 'status')
    try {
      setStatus(await apiGet<SourceControlStatus>({ path: sourcePath('/status') }))
      setFeedback(null)
    } catch (failure) {
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    } finally {
      setBusy((current) => (current === 'status' ? null : current))
    }
  }, [sourcePath])

  useEffect(() => {
    if (!props.open) return
    setDiffTabs([])
    setActiveDiffPath(null)
    setBranchOpen(false)
    setBranches(null)
    void loadStatus()
  }, [loadStatus, props.open])

  useEffect(() => {
    if (!props.open || !props.inline) return
    const refresh = () => void loadStatus()
    window.addEventListener('source-control-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('source-control-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [loadStatus, props.open, props.inline])

  const loadBranches = async (): Promise<void> => {
    setBranchOpen((current) => !current)
    if (branches) return
    try {
      setBranches(
        await apiGet<{ current: string; branches: string[] }>({
          path: sourcePath('/branches'),
        }),
      )
    } catch (failure) {
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    }
  }

  const openDiff = async (file: SourceControlFile): Promise<void> => {
    if (diffTabs.some((tab) => tab.path === file.path)) {
      setActiveDiffPath(file.path)
      return
    }
    setFeedback(null)
    try {
      const next = await apiGet<OpenDiff>({
        path: sourcePath(`/diff?path=${encodeURIComponent(file.path)}`),
      })
      setDiffTabs((tabs) =>
        tabs.some((tab) => tab.path === next.path) ? tabs : [...tabs, next],
      )
      setActiveDiffPath(next.path)
    } catch (failure) {
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    }
  }

  const closeDiff = (path: string): void => {
    const index = diffTabs.findIndex((tab) => tab.path === path)
    const next = diffTabs.filter((tab) => tab.path !== path)
    setDiffTabs(next)
    if (activeDiffPath === path)
      setActiveDiffPath(next[Math.min(index, next.length - 1)]?.path ?? null)
  }

  const moveDiff = (from: string, to: string): void => {
    if (from === to) return
    setDiffTabs((tabs) => {
      const fromIndex = tabs.findIndex((tab) => tab.path === from)
      const toIndex = tabs.findIndex((tab) => tab.path === to)
      if (fromIndex < 0 || toIndex < 0) return tabs
      const next = [...tabs]
      const [moved] = next.splice(fromIndex, 1)
      next.splice(toIndex, 0, moved)
      return next
    })
    setActiveDiffPath(from)
  }

  const generate = async (): Promise<void> => {
    setBusy('generate')
    setFeedback(null)
    try {
      const result = await apiPost<{ message: string }>({
        path: sourcePath('/generate-message'),
        body: {},
      })
      setMessage(result.message)
      setFeedback({ kind: 'success', text: 'Generated a commit message.' })
    } catch (failure) {
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    } finally {
      setBusy(null)
    }
  }

  const commit = async (): Promise<void> => {
    if (!message.trim()) {
      setFeedback({ kind: 'error', text: 'Write a commit message first.' })
      return
    }
    setBusy('commit')
    setFeedback(null)
    try {
      setStatus(
        await apiPost<SourceControlStatus>({
          path: sourcePath('/commit'),
          body: { message: message.trim() },
        }),
      )
      setMessage('')
      notifySourceControlChanged()
      setFeedback({ kind: 'success', text: 'Changes committed.' })
    } catch (failure) {
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    } finally {
      setBusy(null)
    }
  }

  const push = async (): Promise<void> => {
    setBusy('push')
    setFeedback(null)
    try {
      setStatus(
        await apiPost<SourceControlStatus>({ path: sourcePath('/push'), body: {} }),
      )
      notifySourceControlChanged()
      setFeedback({ kind: 'success', text: 'Pushed to the upstream branch.' })
    } catch (failure) {
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    } finally {
      setBusy(null)
    }
  }

  const discard = async (): Promise<void> => {
    setDiscardOpen(false)
    setBusy('discard')
    setFeedback(null)
    try {
      setStatus(
        await apiPost<SourceControlStatus>({ path: sourcePath('/discard'), body: {} }),
      )
      notifySourceControlChanged()
      setFeedback({ kind: 'success', text: 'Working-tree changes discarded.' })
    } catch (failure) {
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    } finally {
      setBusy(null)
    }
  }

  const focusBranch = (direction: 1 | -1): void => {
    const buttons = Array.from(
      branchListRef.current?.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)',
      ) ?? [],
    )
    if (buttons.length === 0) return
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      index === -1
        ? direction > 0
          ? 0
          : buttons.length - 1
        : (index + direction + buttons.length) % buttons.length
    buttons[next]?.focus()
  }
  const switchBranch = async (name: string, create = false): Promise<void> => {
    setBusy('branch')
    setFeedback(null)
    try {
      setStatus(
        await apiPost<SourceControlStatus>({
          path: sourcePath('/branch'),
          body: { name, create },
        }),
      )
      setBranches(null)
      setBranchOpen(false)
      setNewBranch('')
      notifySourceControlChanged()
      setFeedback({
        kind: 'success',
        text: create ? `Created and checked out ${name}.` : `Switched to ${name}.`,
      })
    } catch (failure) {
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    } finally {
      setBusy(null)
    }
  }

  const notifySourceControlChanged = (): void => {
    window.dispatchEvent(new Event('source-control-changed'))
  }
  const disabled = Boolean(busy)
  const canCommit = Boolean(
    status?.isRepo && status.changedFiles > 0 && message.trim() && !busy,
  )
  const canPush = Boolean(status?.isRepo && status.upstream && status.ahead > 0 && !busy)
  const activeDiff =
    diffTabs.find((tab) => tab.path === activeDiffPath) ?? diffTabs[0] ?? null
  const activeDiffIndex = activeDiff
    ? diffTabs.findIndex((tab) => tab.path === activeDiff.path)
    : -1

  const resizeDiffFromPointer = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const handle = event.currentTarget
    const section = handle.nextElementSibling
    const container = handle.parentElement
    if (!(section instanceof HTMLElement) || !(container instanceof HTMLElement)) return
    event.preventDefault()
    const startY = event.clientY
    const startHeight = section.getBoundingClientRect().height
    const minimum = 160
    const maximum = Math.max(
      minimum,
      container.clientHeight - minimum - handle.offsetHeight,
    )
    const move = (moveEvent: PointerEvent) => {
      setDiffHeight(
        Math.max(minimum, Math.min(maximum, startHeight + startY - moveEvent.clientY)),
      )
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  const resizeDiffWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const handle = event.currentTarget
    const section = handle.nextElementSibling
    const container = handle.parentElement
    if (!(section instanceof HTMLElement) || !(container instanceof HTMLElement)) return
    event.preventDefault()
    const current = section.getBoundingClientRect().height
    const minimum = 160
    const maximum = Math.max(
      minimum,
      container.clientHeight - minimum - handle.offsetHeight,
    )
    const delta = event.key === 'ArrowUp' ? 24 : -24
    setDiffHeight(Math.max(minimum, Math.min(maximum, current + delta)))
  }

  const content = (
    <>
      <DialogHeader className='border-b border-border px-4 py-3'>
        <div className='flex items-center gap-2'>
          {status?.isRepo ? (
            <button
              type='button'
              onClick={() => void loadBranches()}
              disabled={disabled}
              className='flex min-h-7 min-w-0 items-center gap-1 rounded-md bg-muted/50 px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50'
              title='Switch branch'
            >
              <GitBranchIcon aria-hidden='true' className='size-3 shrink-0' />
              <span className='min-w-0 break-all text-left font-medium text-foreground'>
                {status.branch || 'HEAD'}
              </span>
              {status.upstream ? (
                <>
                  <span aria-hidden='true'>→</span>
                  <span className='min-w-0 break-all text-left'>{status.upstream}</span>
                  {status.ahead > 0 ? (
                    <span className='flex items-center gap-0.5'>
                      <ArrowUpIcon className='size-3' />
                      {status.ahead}
                    </span>
                  ) : null}
                  {status.behind > 0 ? (
                    <span className='flex items-center gap-0.5'>
                      <ArrowDownIcon className='size-3' />
                      {status.behind}
                    </span>
                  ) : null}
                </>
              ) : null}
              <ChevronDownIcon aria-hidden='true' className='size-3 shrink-0' />
            </button>
          ) : null}
          <div className='ml-auto flex shrink-0 items-center gap-1'>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label='Refresh source control'
              title='Refresh'
              onClick={() => void loadStatus()}
              disabled={disabled}
            >
              <RefreshCwIcon className={cn(busy === 'status' && 'animate-spin')} />
            </Button>
            {!props.inline ? (
              <Button
                type='button'
                variant='ghost'
                size='icon-sm'
                aria-label='Close source control'
                title='Close'
                onClick={() => props.onOpenChange(false)}
              >
                <ChevronLeftIcon />
              </Button>
            ) : null}
          </div>
          {!props.inline ? (
            <DialogTitle className='sr-only'>Source control</DialogTitle>
          ) : null}
        </div>
        {!props.inline ? (
          <DialogDescription className='sr-only'>
            Review, commit, push, and branch the repository changes.
          </DialogDescription>
        ) : null}
      </DialogHeader>

      <div className='flex min-h-0 flex-1 flex-col'>
        <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4'>
          {branchOpen ? (
            <div className='flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3'>
              <p className='text-xs font-medium'>Branches</p>
              <div className='flex items-center gap-2'>
                <Input
                  ref={branchSearchRef}
                  value={branchQuery}
                  onChange={(event) => setBranchQuery(event.target.value)}
                  placeholder='Search branches'
                  className='h-8 min-w-0 flex-1 text-xs'
                  disabled={disabled}
                  aria-label='Search branches'
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown') {
                      event.preventDefault()
                      focusBranch(1)
                    } else if (event.key === 'Escape') {
                      setBranchQuery('')
                    }
                  }}
                />
                <Button
                  type='button'
                  size='icon'
                  variant='outline'
                  className='size-8 shrink-0'
                  aria-label='New branch'
                  title='New branch'
                  disabled={disabled}
                  onClick={() => setNewBranchOpen(true)}
                >
                  <PlusIcon className='size-3.5' />
                </Button>
              </div>
              <div
                ref={branchListRef}
                role='listbox'
                aria-label='Branches'
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    focusBranch(1)
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault()
                    focusBranch(-1)
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    branchSearchRef.current?.focus()
                  }
                }}
                className='flex max-h-40 flex-col gap-0.5 overflow-y-auto'
              >
                {branches?.branches
                  .filter((branch) =>
                    branch.toLowerCase().includes(branchQuery.trim().toLowerCase()),
                  )
                  .map((branch) => (
                    <button
                      key={branch}
                      type='button'
                      disabled={disabled || branch === status?.branch}
                      onClick={() => void switchBranch(branch)}
                      className={cn(
                        'flex items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted disabled:opacity-50',
                        branch === status?.branch && 'bg-muted text-foreground',
                      )}
                    >
                      <span className='truncate'>{branch}</span>
                      {branch === status?.branch ? (
                        <CheckIcon aria-label='Current branch' className='size-3' />
                      ) : null}
                    </button>
                  ))}
              </div>
            </div>
          ) : null}

          {feedback ? (
            <p
              role='status'
              className={cn(
                'text-xs',
                feedback.kind === 'error'
                  ? 'text-destructive'
                  : feedback.kind === 'success'
                    ? 'text-success'
                    : 'text-muted-foreground',
              )}
            >
              {feedback.text}
            </p>
          ) : null}
          {!status && busy === 'status' ? (
            <p className='text-xs text-muted-foreground'>Checking the working tree…</p>
          ) : null}
          {status && !status.isRepo ? (
            <div className='rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground'>
              This folder is not a Git repository.
            </div>
          ) : null}

          {status?.isRepo ? (
            <>
              <div className='flex flex-col gap-1.5'>
                <div className='flex items-center justify-between gap-2'>
                  <label
                    htmlFor={messageId}
                    className='text-xs font-medium text-muted-foreground'
                  >
                    Commit message
                  </label>
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    className='h-7 gap-1 px-1.5 text-xs'
                    disabled={disabled || status.changedFiles === 0}
                    onClick={() => void generate()}
                  >
                    {busy === 'generate' ? (
                      <>
                        <RefreshCwIcon className='size-3 animate-spin' />
                        Generating…
                      </>
                    ) : (
                      <>
                        <SparklesIcon className='size-3' />
                        Generate
                      </>
                    )}
                  </Button>
                </div>
                <textarea
                  id={messageId}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  disabled={disabled}
                  rows={3}
                  placeholder='Describe the changes…'
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                      event.preventDefault()
                      void commit()
                    }
                  }}
                  className='min-h-20 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50'
                />
                <div className='flex flex-col gap-2 sm:flex-row'>
                  <Button
                    type='button'
                    className='flex-1 gap-1'
                    disabled={!canCommit}
                    onClick={() => void commit()}
                  >
                    {busy === 'commit' ? (
                      <>
                        <RefreshCwIcon className='size-3 animate-spin' />
                        Committing…
                      </>
                    ) : (
                      <>
                        <CheckIcon className='size-3' />
                        Commit{' '}
                        {status.changedFiles > 0
                          ? `${status.changedFiles} ${status.changedFiles === 1 ? 'file' : 'files'}`
                          : ''}
                      </>
                    )}
                  </Button>
                  {status.upstream && status.ahead > 0 ? (
                    <Button
                      type='button'
                      variant='outline'
                      className='flex-1 gap-1'
                      disabled={!canPush}
                      onClick={() => void push()}
                    >
                      {busy === 'push' ? (
                        <>
                          <RefreshCwIcon className='size-3 animate-spin' />
                          Pushing…
                        </>
                      ) : (
                        <>
                          <UploadIcon className='size-3' />
                          Push {status.ahead}
                        </>
                      )}
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className='flex items-center gap-1 border-t border-border pt-2.5'>
                <button
                  type='button'
                  onClick={() => setBranchOpen(false)}
                  className='flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left text-xs font-semibold hover:bg-muted'
                  aria-expanded
                >
                  <ChevronDownIcon className='size-3.5 text-muted-foreground' />
                  Changes
                  <span className='ml-auto tabular-nums text-muted-foreground'>
                    {status.changedFiles}
                  </span>
                </button>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-sm'
                  aria-label='Discard all changes'
                  title='Discard all changes'
                  disabled={disabled || status.changedFiles === 0}
                  onClick={() => setDiscardOpen(true)}
                >
                  <Undo2Icon className='size-3.5' />
                </Button>
              </div>
              {status.files.length === 0 ? (
                <p className='rounded-md border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground'>
                  No uncommitted changes.
                </p>
              ) : (
                <ul className='flex flex-col gap-0.5'>
                  {status.files.map((file) => {
                    const parts = file.path.split('/')
                    const name = parts.pop() ?? file.path
                    const directory = parts.join('/')
                    return (
                      <li key={file.path}>
                        <button
                          type='button'
                          onClick={() => void openDiff(file)}
                          title={`View ${file.path}`}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted',
                            activeDiff?.path === file.path && 'bg-muted',
                          )}
                        >
                          <span className='flex min-w-0 flex-1 items-baseline gap-1.5'>
                            <span className='max-w-[62%] truncate text-xs font-medium'>
                              {name}
                            </span>
                            {directory ? (
                              <span className='min-w-0 flex-1 truncate text-[11px] text-muted-foreground'>
                                {directory}
                              </span>
                            ) : null}
                          </span>
                          <span
                            className={cn(
                              'flex h-[18px] min-w-[18px] items-center justify-center rounded bg-muted px-1 text-[11px] font-semibold',
                              statusTone(file.status),
                            )}
                          >
                            {file.status}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}

              {status.commits.length > 0 ? (
                <div className='border-t border-border pt-2.5'>
                  <p className='pb-1 text-xs font-semibold'>Unpushed commits</p>
                  <ul className='max-h-[220px] overflow-auto'>
                    {status.commits.map((commit) => (
                      <li
                        key={commit.hash}
                        className='flex items-start gap-2 border-t border-border py-2 first:border-t-0'
                      >
                        <code className='mt-0.5 shrink-0 font-mono text-[11px] text-muted-foreground'>
                          {commit.shortHash}
                        </code>
                        <div className='min-w-0 flex-1'>
                          <p className='truncate text-xs'>{commit.subject}</p>
                          <p className='mt-0.5 truncate text-[11px] text-muted-foreground'>
                            {commit.author}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
        {activeDiff ? (
          <>
            <div
              role='separator'
              aria-orientation='horizontal'
              aria-label='Resize diff view'
              title='Drag to resize'
              tabIndex={0}
              onPointerDown={resizeDiffFromPointer}
              onKeyDown={resizeDiffWithKeyboard}
              onDoubleClick={() => setDiffHeight(null)}
              className='group flex h-2 shrink-0 cursor-row-resize items-center justify-center border-y border-border bg-background hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40'
            >
              <span className='h-0.5 w-8 rounded-full bg-border transition-colors group-hover:bg-muted-foreground' />
            </div>
            <section
              aria-label='File diffs'
              style={diffHeight !== null ? { height: diffHeight } : undefined}
              className={cn(
                'flex min-h-40 shrink-0 flex-col bg-background',
                diffHeight === null && 'h-[45%]',
              )}
            >
              <div
                role='tablist'
                aria-label='Open file diffs'
                className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-muted/20 px-2 py-1'
              >
                {diffTabs.map((tab, index) => {
                  const active = tab.path === activeDiff.path
                  return (
                    <div
                      key={tab.path}
                      id={`source-control-diff-tab-${index}`}
                      role='tab'
                      aria-controls='source-control-diff-panel'
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      title={tab.path}
                      draggable
                      onDragStart={(event) => {
                        draggedTab.current = tab.path
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', tab.path)
                      }}
                      onDragOver={(event) => {
                        if (!draggedTab.current) return
                        event.preventDefault()
                        event.dataTransfer.dropEffect = 'move'
                      }}
                      onDrop={(event) => {
                        event.preventDefault()
                        event.stopPropagation()
                        if (draggedTab.current) moveDiff(draggedTab.current, tab.path)
                        draggedTab.current = null
                      }}
                      onDragEnd={() => {
                        draggedTab.current = null
                      }}
                      onClick={() => setActiveDiffPath(tab.path)}
                      onKeyDown={(event) => {
                        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                          event.preventDefault()
                          const direction = event.key === 'ArrowRight' ? 1 : -1
                          const nextIndex =
                            (index + direction + diffTabs.length) % diffTabs.length
                          setActiveDiffPath(diffTabs[nextIndex].path)
                          document
                            .getElementById(`source-control-diff-tab-${nextIndex}`)
                            ?.focus()
                          return
                        }
                        if (event.key !== 'Enter' && event.key !== ' ') return
                        event.preventDefault()
                        setActiveDiffPath(tab.path)
                      }}
                      className={cn(
                        'flex h-7 min-w-0 shrink-0 cursor-pointer items-center gap-1 rounded-t-md border border-b-0 px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                        active
                          ? 'border-border bg-background text-foreground'
                          : 'border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      )}
                    >
                      <span className='max-w-48 truncate'>{diffName(tab.path)}</span>
                      <button
                        type='button'
                        aria-label={`Close ${diffName(tab.path)}`}
                        title='Close'
                        onClick={(event) => {
                          event.stopPropagation()
                          closeDiff(tab.path)
                        }}
                        className='rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
                      >
                        <XIcon className='size-3' />
                      </button>
                    </div>
                  )
                })}
              </div>
              <div
                id='source-control-diff-panel'
                role='tabpanel'
                aria-labelledby={`source-control-diff-tab-${activeDiffIndex}`}
                className='flex min-h-0 flex-1 flex-col overflow-hidden p-3'
              >
                <DiffView
                  path={activeDiff.path}
                  diff={activeDiff.diff}
                  truncated={activeDiff.truncated}
                  binary={activeDiff.binary}
                  media={activeDiff.media}
                  workingAvailable={activeDiff.workingAvailable}
                  headAvailable={activeDiff.headAvailable}
                  mediaUrl={(side) =>
                    apiUrl(
                      sourcePath(
                        `/media?path=${encodeURIComponent(activeDiff.path)}&side=${side}`,
                      ),
                    )
                  }
                />
              </div>
            </section>
          </>
        ) : null}
      </div>
    </>
  )

  return (
    <>
      {props.inline ? (
        <section
          aria-label='Source control'
          className='flex h-full min-h-0 flex-col bg-background'
        >
          {content}
        </section>
      ) : (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
          <DialogContent
            showCloseButton={false}
            className='top-0 left-auto right-0 h-dvh w-full max-w-xl translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 rounded-none rounded-l-xl p-0 sm:max-w-xl'
          >
            {content}
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={newBranchOpen} onOpenChange={setNewBranchOpen}>
        <DialogContent className='sm:max-w-sm'>
          <DialogHeader>
            <DialogTitle>New branch</DialogTitle>
            <DialogDescription>Create and switch to a new branch.</DialogDescription>
          </DialogHeader>
          <div className='flex items-center gap-2'>
            <Input
              autoFocus
              value={newBranch}
              onChange={(event) => setNewBranch(event.target.value)}
              placeholder='Branch name'
              className='h-8 text-xs'
              disabled={disabled}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && newBranch.trim()) {
                  event.preventDefault()
                  setNewBranchOpen(false)
                  void switchBranch(newBranch.trim(), true)
                }
              }}
            />
            <Button
              type='button'
              size='sm'
              disabled={disabled || !newBranch.trim()}
              onClick={() => {
                setNewBranchOpen(false)
                void switchBranch(newBranch.trim(), true)
              }}
            >
              Create
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard all changes?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes staged, unstaged, and untracked files in the repository. It
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void discard()}>
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
