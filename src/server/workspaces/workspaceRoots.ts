import { realpath } from 'node:fs/promises'

import { ERROR_CODES, AgentCenterError } from '../../core/errors/AgentCenterError'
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
  let cache: {
    at: number | null
    result: Promise<{ name: string; workspaces: ProjectWorkspace[] }>
  } | null = null

  const listing = (options: { fresh?: boolean } = {}) => {
    if (
      !options.fresh &&
      cache &&
      (cache.at === null || Date.now() - cache.at < cacheFor)
    )
      return cache.result
    const entry = {
      at: null as number | null,
      result: listProjectWorkspaces({ root: props.root }),
    }
    cache = entry
    void entry.result.then(
      () => {
        entry.at = Date.now()
      },
      () => {
        if (cache === entry) cache = null
      },
    )
    return entry.result
  }

  const list = async (options: { fresh?: boolean } = {}) =>
    (await listing(options)).workspaces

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
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'That workspace is no longer available. Refresh the worktree list.',
      })
    return found
  }

  const resolveRoot = async (id?: string | null): Promise<string> => {
    const wanted = (id ?? '').trim()
    if (!wanted || wanted === 'main') return realpath(props.root).catch(() => props.root)
    const workspace = await resolve(wanted)
    return realpath(workspace.path).catch(() => workspace.path)
  }

  return { listing, list, main, resolve, resolveRoot }
}

export type WorkspaceRoots = ReturnType<typeof createWorkspaceRoots>
