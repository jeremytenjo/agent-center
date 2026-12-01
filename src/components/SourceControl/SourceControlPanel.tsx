import { useCallback, useEffect, useId, useRef, useState } from 'react'
import useSWRSubscription from 'swr/subscription'
import { PatchDiff } from '@pierre/diffs/react'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'

import { registerAgentCenterDiffThemes } from './pierreTheme'
import { BinaryView, type BinarySide } from './BinaryView'
import { BranchLabel } from './BranchLabel'
import { RemoteRepositoryLink } from './RemoteRepositoryLink'
import {
  SourceControlWorkspace,
  type SourceControlWorkspacePanel,
} from './SourceControlWorkspace'
import type { ProjectMedia } from '../../lib/projectMedia/projectMedia'
import type { GitRemoteLink } from '../../lib/gitRemote/gitRemote'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  RefreshCwIcon,
  SparklesIcon,
  Undo2Icon,
  UploadIcon,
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
import { apiGet, apiPost, apiUrl } from '../../utils/api'
import { cn } from '../../lib/utils'
import { firstChangedLine } from '../../lib/sourceControl/diffLine'
import {
  dispatchSourceControlChanged,
  SOURCE_CONTROL_CHANGES_KEY,
  subscribeSourceControlChanges,
} from '../../lib/sourceControl/sourceControlEvents'
import {
  PROJECT_FILE_CHANGES_KEY,
  sameProjectRelativePath,
  subscribeProjectFileChanges,
} from '../../lib/workspaceProjectFile/workspaceProjectFile'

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
  remoteLink: GitRemoteLink | null
}

type Feedback = { kind: 'success' | 'error' | 'info'; text: string }
type Busy = 'status' | 'generate' | 'commit' | 'push' | 'discard' | null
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
          key={props.diff.length}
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
  const diffTabsRef = useRef(diffTabs)
  diffTabsRef.current = diffTabs
  const [activeTab, setActiveTab] = useState('changes')
  const [changesOpen, setChangesOpen] = useState(true)
  const [discardOpen, setDiscardOpen] = useState(false)
  const fileChangesKey = props.open ? PROJECT_FILE_CHANGES_KEY : null
  const sourceControlKey = props.open ? SOURCE_CONTROL_CHANGES_KEY : null
  const { data: changedFiles } = useSWRSubscription(
    fileChangesKey,
    subscribeProjectFileChanges,
  )
  const { data: sourceControlRevision } = useSWRSubscription(
    sourceControlKey,
    subscribeSourceControlChanges,
  )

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

  const refreshAllOpenDiffs = useCallback(async (): Promise<void> => {
    const tabs = diffTabsRef.current
    if (tabs.length === 0) return
    const updated = await Promise.all(
      tabs.map(async (tab) => {
        try {
          return await apiGet<OpenDiff>({
            path: sourcePath(`/diff?path=${encodeURIComponent(tab.path)}`),
          })
        } catch {
          return tab
        }
      }),
    )
    setDiffTabs(updated)
  }, [sourcePath])

  const refreshDiffForPath = useCallback(
    async (filePath: string): Promise<void> => {
      const tab = diffTabsRef.current.find((entry) =>
        sameProjectRelativePath(entry.path, filePath),
      )
      if (!tab) return
      try {
        const next = await apiGet<OpenDiff>({
          path: sourcePath(`/diff?path=${encodeURIComponent(tab.path)}`),
        })
        setDiffTabs((tabs) =>
          tabs.map((entry) => (entry.path === tab.path ? next : entry)),
        )
      } catch {
        /* Keep the previous diff if revalidation fails. */
      }
    },
    [sourcePath],
  )

  useEffect(() => {
    if (!props.open) return
    setDiffTabs([])
    setActiveTab('changes')
    void loadStatus()
  }, [loadStatus, props.open])

  useEffect(() => {
    if (!props.open || !changedFiles) return
    void loadStatus()
    changedFiles.paths.forEach((path) => void refreshDiffForPath(path))
  }, [changedFiles, loadStatus, props.open, refreshDiffForPath])

  useEffect(() => {
    if (!props.open || sourceControlRevision === undefined) return
    void loadStatus()
    void refreshAllOpenDiffs()
  }, [loadStatus, props.open, refreshAllOpenDiffs, sourceControlRevision])

  useEffect(() => {
    if (!props.open || !props.inline) return
    const refresh = (): void => {
      void loadStatus()
      void refreshAllOpenDiffs()
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [loadStatus, props.open, props.inline, refreshAllOpenDiffs])

  const openDiff = async (file: SourceControlFile): Promise<void> => {
    if (diffTabs.some((tab) => tab.path === file.path)) {
      setActiveTab(file.path)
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
      setActiveTab(next.path)
    } catch (failure) {
      setActiveTab('changes')
      setFeedback({
        kind: 'error',
        text: failure instanceof Error ? failure.message : String(failure),
      })
    }
  }

  const closeDiff = (path: string): void => {
    setDiffTabs((tabs) => tabs.filter((tab) => tab.path !== path))
  }
  const openInFilesPanel = (path: string, line?: number): void => {
    window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
    window.dispatchEvent(
      new CustomEvent('workspace-open-file', {
        detail: line ? { path, line } : path,
      }),
    )
  }

  const resetDiffTabs = (): void => {
    setDiffTabs([])
    setActiveTab('changes')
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
      resetDiffTabs()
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
      resetDiffTabs()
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

  const notifySourceControlChanged = (): void => {
    dispatchSourceControlChanged()
  }
  const disabled = Boolean(busy)
  const canCommit = Boolean(
    status?.isRepo && status.changedFiles > 0 && message.trim() && !busy,
  )
  const canPush = Boolean(status?.isRepo && status.upstream && status.ahead > 0 && !busy)
  const activePanelId =
    activeTab === 'changes' || diffTabs.some((tab) => tab.path === activeTab)
      ? activeTab
      : 'changes'
  const changesContent = (
    <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4'>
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
              onClick={() => setChangesOpen((open) => !open)}
              className='flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left text-xs font-semibold hover:bg-muted'
              aria-expanded={changesOpen}
            >
              <ChevronDownIcon
                className={cn(
                  'size-3.5 text-muted-foreground transition-transform',
                  !changesOpen && '-rotate-90',
                )}
              />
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
          {changesOpen ? (
            status.files.length === 0 ? (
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
                          activePanelId === file.path && 'bg-muted',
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
            )
          ) : null}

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
  )

  const workspacePanels: SourceControlWorkspacePanel[] = [
    {
      id: 'changes',
      title: 'Changes',
      tooltip: 'Commit message and changed files',
      closable: false,
      content: changesContent,
    },
    ...diffTabs.map((tab) => ({
      id: tab.path,
      title: diffName(tab.path),
      tooltip: tab.path,
      closable: true,
      content: (
        <div className='flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3'>
          {props.inline ? (
            <div className='flex shrink-0 justify-end'>
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => openInFilesPanel(tab.path, firstChangedLine(tab.diff))}
              >
                Open file
              </Button>
            </div>
          ) : null}
          <DiffView
            path={tab.path}
            diff={tab.diff}
            truncated={tab.truncated}
            binary={tab.binary}
            media={tab.media}
            workingAvailable={tab.workingAvailable}
            headAvailable={tab.headAvailable}
            mediaUrl={(side) =>
              apiUrl(
                sourcePath(`/media?path=${encodeURIComponent(tab.path)}&side=${side}`),
              )
            }
          />
        </div>
      ),
    })),
  ]

  const content = (
    <>
      <DialogHeader className='border-b border-border px-4 py-3'>
        <div className='flex items-center gap-2'>
          {status?.isRepo ? (
            <BranchLabel
              branch={status.branch}
              upstream={status.upstream}
              ahead={status.ahead}
              behind={status.behind}
            />
          ) : null}
          <div className='ml-auto flex shrink-0 items-center gap-1'>
            {status?.remoteLink ? (
              <RemoteRepositoryLink link={status.remoteLink} />
            ) : null}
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
            Review, commit, and push the repository changes.
          </DialogDescription>
        ) : null}
      </DialogHeader>
      <div className='min-h-0 flex-1'>
        <SourceControlWorkspace
          panels={workspacePanels}
          activeId={activePanelId}
          onActiveChange={setActiveTab}
          onClose={closeDiff}
        />
      </div>
    </>
  )

  return (
    <>
      {props.inline ? (
        <section
          aria-label='Source control'
          data-source-control
          className='flex h-full min-h-0 flex-col bg-background'
        >
          {content}
        </section>
      ) : (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
          <DialogContent
            showCloseButton={false}
            data-source-control
            className='top-0 left-auto right-0 h-dvh w-full max-w-xl translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 rounded-none rounded-l-xl p-0 sm:max-w-xl'
          >
            {content}
          </DialogContent>
        </Dialog>
      )}

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent data-source-control data-source-control-modal>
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
