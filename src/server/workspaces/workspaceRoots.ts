import { realpath } from 'node:fs/promises'

import { ERROR_CODES, FeatureManagerError } from '../../core/errors/FeatureManagerError'
import {
  listProjectWorkspaces,
  type ProjectWorkspace,
} from '../../core/repositories/listProjectWorkspaces/listProjectWorkspaces'

const cacheFor = 750

/**
 * Resolves the workspace a request scopes to. The list comes from git, so a
 * caller can only ever address a checkout that git itself reports for the
 * configured root — a made-up id cannot escape the repository.
 */
export function createWorkspaceRoots(props: { root: string }) {
  let cache: { at: number; workspaces: ProjectWorkspace[] } | null = null

  const list = async (options: { fresh?: boolean } = {}): Promise<ProjectWorkspace[]> => {
    if (!options.fresh && cache && Date.now() - cache.at < cacheFor)
      return cache.workspaces
    const { workspaces } = await listProjectWorkspaces({ root: props.root })
    cache = { at: Date.now(), workspaces }
    return workspaces
  }

  /**
   * The canonical checkout needs no git lookup: the server is already rooted
   * there, and a repository without worktree metadata must still work.
   */
  const checkout = (): ProjectWorkspace => ({
    id: 'main',
    path: props.root,
    branch: null,
    name: 'Main',
    main: true,
    lastModified: null,
  })

  const main = async (): Promise<ProjectWorkspace> => {
    const workspaces = await list().catch(() => [])
    return workspaces.find((workspace) => workspace.main) ?? checkout()
  }

  /** An empty id means the canonical checkout, which is also `main`. */
  const resolve = async (id?: string | null): Promise<ProjectWorkspace> => {
    const wanted = (id ?? '').trim()
    if (!wanted || wanted === 'main') return main()
    const workspaces = await list().catch(() => [])
    const workspace = workspaces.find((candidate) => candidate.id === wanted)
    if (workspace) return workspace
    const fresh = await list({ fresh: true }).catch(() => [])
    const found = fresh.find((candidate) => candidate.id === wanted)
    if (!found)
      throw new FeatureManagerError({
        code: ERROR_CODES.invalidArguments,
        message: 'That workspace is no longer available. Refresh the worktree list.',
      })
    return found
  }

  const resolveRoot = async (id?: string | null): Promise<string> => {
    const workspace = await resolve(id)
    return realpath(workspace.path).catch(() => workspace.path)
  }

  return { list, main, resolve, resolveRoot }
}

export type WorkspaceRoots = ReturnType<typeof createWorkspaceRoots>
