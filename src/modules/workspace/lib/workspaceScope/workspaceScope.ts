import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { useSyncExternalStore } from 'react'
import { getProjectStartup } from '../../../../utils/project/projectStartup/projectStartup'

export const MAIN_WORKSPACE_ID = 'main'

const storageKey = (): string =>
  projectStorageKey({ key: 'agent-center.active-workspace' })

const readStoredWorkspace = (): string => {
  if (typeof window === 'undefined') return MAIN_WORKSPACE_ID
  const fallback = getProjectStartup()?.workspace?.workspaceId ?? MAIN_WORKSPACE_ID
  try {
    return window.sessionStorage.getItem(storageKey()) || fallback
  } catch {
    return fallback
  }
}

let activeWorkspaceId: string | null = null
const listeners = new Set<() => void>()

const normalize = (id: string | null | undefined): string => {
  const value = (id ?? '').trim()
  return value || MAIN_WORKSPACE_ID
}

/** The workspace id (`main` or a worktree id) the project panels read. */
export function getActiveWorkspaceId(): string {
  activeWorkspaceId ??= readStoredWorkspace()
  return activeWorkspaceId
}

export function setActiveWorkspaceId(id: string | null | undefined): void {
  const next = normalize(id)
  if (next === getActiveWorkspaceId()) return
  activeWorkspaceId = next
  try {
    window.sessionStorage.setItem(storageKey(), next)
  } catch {
    /* Keep the in-memory selection. */
  }
  for (const listener of listeners) listener()
}

export function subscribeActiveWorkspace(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useActiveWorkspaceId(): string {
  return useSyncExternalStore(
    subscribeActiveWorkspace,
    getActiveWorkspaceId,
    () => MAIN_WORKSPACE_ID,
  )
}

/**
 * A request path whose cache entry belongs to the active workspace, so a
 * switch never serves the previous worktree's listing.
 */
export function scopedProjectPath(
  path: string,
  id: string = getActiveWorkspaceId(),
): string {
  if (id === MAIN_WORKSPACE_ID) return path
  return `${path}${path.includes('?') ? '&' : '?'}workspace=${encodeURIComponent(id)}`
}
