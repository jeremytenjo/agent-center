import { useEffect, useRef, useState } from 'react'

import {
  startWorkspaceDevServer,
  type WorkspaceSummary,
} from '@agent-center/modules/workspace/lib/workspaceServers/workspaceServers'

/**
 * Starts the active worktree's development server once. Main is served by the
 * project's own development server; a worktree needs the dev process Agent
 * Center boots for it.
 */
export function useWorkspaceDevServer(props: {
  workspace: WorkspaceSummary | undefined
}) {
  const activeWorkspace = props.workspace
  const dev = activeWorkspace && !activeWorkspace.main ? activeWorkspace.dev : null
  const [devError, setDevError] = useState<string | null>(null)
  const startRequested = useRef<string | null>(null)

  useEffect(() => {
    if (!activeWorkspace || activeWorkspace.main) return
    if (dev && dev.status !== 'stopped') return
    if (startRequested.current === activeWorkspace.id) return
    startRequested.current = activeWorkspace.id
    let disposed = false
    setDevError(null)
    void startWorkspaceDevServer(activeWorkspace.id).catch((error: unknown) => {
      if (disposed) return
      setDevError(error instanceof Error ? error.message : String(error))
    })
    return () => {
      disposed = true
    }
  }, [activeWorkspace, dev])

  return { devError }
}
