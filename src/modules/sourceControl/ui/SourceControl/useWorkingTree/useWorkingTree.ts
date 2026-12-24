import { useCallback, useEffect, useRef, useState } from 'react'
import useSWRSubscription from 'swr/subscription'

import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '../../../../workspace/lib/workspaceScope/workspaceScope'
import {
  PROJECT_FILE_CHANGES_KEY,
  sameProjectRelativePath,
  subscribeProjectFileChanges,
} from '../../../../workspace/lib/workspaceProjectFile/workspaceProjectFile'
import type { ProjectMedia } from '../../../../../utils/project/projectMedia/projectMedia'
import type { GitRemoteLink } from '../../../core/gitRemote/gitRemote'
import { apiGet, apiPost } from '../../../../../utils/api/api/api'
import {
  dispatchSourceControlChanged,
  SOURCE_CONTROL_CHANGES_KEY,
  subscribeSourceControlChanges,
} from '../../../lib/sourceControl/sourceControlEvents'

export type SourceControlFile = {
  path: string
  status: string
  untracked: boolean
  staged: boolean
  unstaged: boolean
}

export type SourceControlCommit = {
  hash: string
  shortHash: string
  subject: string
  author: string
  timestamp: number
}

export type SourceControlStatus = {
  isRepo: boolean
  branch: string
  upstream: string | null
  ahead: number
  behind: number
  files: SourceControlFile[]
  changedFiles: number
  commits: SourceControlCommit[]
  remoteLink: GitRemoteLink | null
}

export type SourceControlFeedback = { kind: 'success' | 'error' | 'info'; text: string }
export type SourceControlBusy =
  | 'status'
  | 'generate'
  | 'commit'
  | 'push'
  | 'discard'
  | null
export type OpenDiff = {
  path: string
  diff: string
  truncated: boolean
  binary: boolean
  media: ProjectMedia | null
  workingAvailable: boolean
  headAvailable: boolean
}

const failureText = (failure: unknown): string =>
  failure instanceof Error ? failure.message : String(failure)

export type UseWorkingTreeProps = {
  open: boolean
  basePath?: string
  inline?: boolean
  initialPath?: string | null
  diffRequest?: { path: string; id: number } | null
}

/**
 * The open diff tabs and the tab shown. A tab whose diff cannot be refreshed
 * keeps its previous diff.
 */
function useDiffTabs(props: {
  fetchDiff: (path: string) => Promise<OpenDiff>
  onFeedback: (feedback: SourceControlFeedback | null) => void
}) {
  const { fetchDiff } = props
  const [diffTabs, setDiffTabs] = useState<OpenDiff[]>([])
  const diffTabsRef = useRef(diffTabs)
  diffTabsRef.current = diffTabs
  const [activeTab, setActiveTab] = useState('changes')

  const refreshAllOpenDiffs = useCallback(async (): Promise<void> => {
    const tabs = diffTabsRef.current
    if (tabs.length === 0) return
    const updated = await Promise.all(
      tabs.map(async (tab) => {
        try {
          return await fetchDiff(tab.path)
        } catch {
          return tab
        }
      }),
    )
    setDiffTabs(updated)
  }, [fetchDiff])

  const refreshDiffForPath = useCallback(
    async (filePath: string): Promise<void> => {
      const tab = diffTabsRef.current.find((entry) =>
        sameProjectRelativePath(entry.path, filePath),
      )
      if (!tab) return
      try {
        const next = await fetchDiff(tab.path)
        setDiffTabs((tabs) =>
          tabs.map((entry) => (entry.path === tab.path ? next : entry)),
        )
      } catch {
        /* Keep the previous diff if revalidation fails. */
      }
    },
    [fetchDiff],
  )

  const openDiff = async (file: { path: string }): Promise<void> => {
    if (diffTabsRef.current.some((tab) => tab.path === file.path)) {
      setActiveTab(file.path)
      return
    }
    props.onFeedback(null)
    try {
      const next = await fetchDiff(file.path)
      setDiffTabs((tabs) =>
        tabs.some((tab) => tab.path === next.path) ? tabs : [...tabs, next],
      )
      setActiveTab(next.path)
    } catch (failure) {
      setActiveTab('changes')
      props.onFeedback({ kind: 'error', text: failureText(failure) })
    }
  }

  const closeDiff = (path: string): void => {
    setDiffTabs((tabs) => tabs.filter((tab) => tab.path !== path))
  }

  const resetDiffTabs = (): void => {
    setDiffTabs([])
    setActiveTab('changes')
  }

  return {
    diffTabs,
    diffTabsRef,
    setDiffTabs,
    activeTab,
    setActiveTab,
    refreshAllOpenDiffs,
    refreshDiffForPath,
    openDiff,
    closeDiff,
    resetDiffTabs,
  }
}

/** Generate, commit, push and discard, each with its busy state and feedback. */
function useRepositoryActions(props: {
  sourcePath: (path: string) => string
  message: string
  setMessage: (message: string) => void
  setStatus: (status: SourceControlStatus) => void
  setFeedback: (feedback: SourceControlFeedback | null) => void
  setBusy: (busy: SourceControlBusy) => void
  resetDiffTabs: () => void
}) {
  const {
    sourcePath,
    message,
    setMessage,
    setStatus,
    setFeedback,
    setBusy,
    resetDiffTabs,
  } = props
  /** Runs one repository action with its busy state and success or failure feedback. */
  const runAction = async (action: {
    busy: Exclude<SourceControlBusy, null>
    run: () => Promise<void>
    success: string
  }): Promise<void> => {
    setBusy(action.busy)
    setFeedback(null)
    try {
      await action.run()
      setFeedback({ kind: 'success', text: action.success })
    } catch (failure) {
      setFeedback({ kind: 'error', text: failureText(failure) })
    } finally {
      setBusy(null)
    }
  }

  const generate = (): Promise<void> =>
    runAction({
      busy: 'generate',
      success: 'Generated a commit message.',
      run: async () => {
        const result = await apiPost<{ message: string }>({
          path: sourcePath('/generate-message'),
          body: {},
        })
        setMessage(result.message)
      },
    })

  const commit = async (): Promise<void> => {
    if (!message.trim()) {
      setFeedback({ kind: 'error', text: 'Write a commit message first.' })
      return
    }
    await runAction({
      busy: 'commit',
      success: 'Changes committed.',
      run: async () => {
        setStatus(
          await apiPost<SourceControlStatus>({
            path: sourcePath('/commit'),
            body: { message: message.trim() },
          }),
        )
        setMessage('')
        resetDiffTabs()
        dispatchSourceControlChanged()
      },
    })
  }

  const push = (): Promise<void> =>
    runAction({
      busy: 'push',
      success: 'Pushed to the upstream branch.',
      run: async () => {
        setStatus(
          await apiPost<SourceControlStatus>({ path: sourcePath('/push'), body: {} }),
        )
        dispatchSourceControlChanged()
      },
    })

  const discard = (): Promise<void> =>
    runAction({
      busy: 'discard',
      success: 'Working-tree changes discarded.',
      run: async () => {
        setStatus(
          await apiPost<SourceControlStatus>({ path: sourcePath('/discard'), body: {} }),
        )
        resetDiffTabs()
        dispatchSourceControlChanged()
      },
    })

  return { generate, commit, push, discard }
}

/**
 * The working tree behind the source control panel: its status, the open diff
 * tabs, and the generate, commit, push, and discard actions. Status and open
 * diffs refresh when project files or the repository change.
 */
export function useWorkingTree(props: UseWorkingTreeProps) {
  const [status, setStatus] = useState<SourceControlStatus | null>(null)
  const [message, setMessage] = useState('')
  const [feedback, setFeedback] = useState<SourceControlFeedback | null>(null)
  const [busy, setBusy] = useState<SourceControlBusy>(null)
  const basePath = props.basePath ?? '/api/source-control'
  const workspaceId = useActiveWorkspaceId()
  const sourcePath = useCallback(
    (path: string): string => {
      const fullPath = `${basePath}${path}`
      return props.basePath ? fullPath : scopedProjectPath(fullPath, workspaceId)
    },
    [basePath, props.basePath, workspaceId],
  )
  const { data: changedFiles } = useSWRSubscription(
    props.open ? PROJECT_FILE_CHANGES_KEY : null,
    subscribeProjectFileChanges,
  )
  const { data: sourceControlRevision } = useSWRSubscription(
    props.open ? SOURCE_CONTROL_CHANGES_KEY : null,
    subscribeSourceControlChanges,
  )

  const fetchDiff = useCallback(
    (path: string) =>
      apiGet<OpenDiff>({ path: sourcePath(`/diff?path=${encodeURIComponent(path)}`) }),
    [sourcePath],
  )
  const {
    diffTabs,
    diffTabsRef,
    setDiffTabs,
    activeTab,
    setActiveTab,
    refreshAllOpenDiffs,
    refreshDiffForPath,
    openDiff,
    closeDiff,
    resetDiffTabs,
  } = useDiffTabs({ fetchDiff, onFeedback: setFeedback })

  const loadStatus = useCallback(async (): Promise<void> => {
    setBusy((current) => current ?? 'status')
    try {
      setStatus(await apiGet<SourceControlStatus>({ path: sourcePath('/status') }))
      setFeedback(null)
    } catch (failure) {
      setFeedback({ kind: 'error', text: failureText(failure) })
    } finally {
      setBusy((current) => (current === 'status' ? null : current))
    }
  }, [sourcePath])

  useEffect(() => {
    if (!props.open) return
    diffTabsRef.current = []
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

  useEffect(() => {
    if (props.open && props.initialPath) void openDiff({ path: props.initialPath })
  }, [props.open, props.initialPath])

  useEffect(() => {
    if (props.open && props.diffRequest) void openDiff({ path: props.diffRequest.path })
  }, [props.open, props.diffRequest?.id])

  const { generate, commit, push, discard } = useRepositoryActions({
    sourcePath,
    message,
    setMessage,
    setStatus,
    setFeedback,
    setBusy,
    resetDiffTabs,
  })

  const activePanelId =
    activeTab === 'changes' || diffTabs.some((tab) => tab.path === activeTab)
      ? activeTab
      : 'changes'

  return {
    status,
    message,
    setMessage,
    feedback,
    busy,
    diffTabs,
    activePanelId,
    setActiveTab,
    sourcePath,
    openDiff,
    closeDiff,
    generate,
    commit,
    push,
    discard,
  }
}
