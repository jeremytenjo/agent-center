import { execFile } from 'node:child_process'
import { relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

import { ERROR_CODES, FeatureManagerError } from '../../errors/FeatureManagerError'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { readFeatureAgents } from '../../agents/featureAgents/featureAgents'
import { listProjectWorkspaces } from '../listProjectWorkspaces/listProjectWorkspaces'
import { pruneMergedWorktrees } from '../pruneMergedWorktrees/pruneMergedWorktrees'

const git = promisify(execFile)
const conflict = (message: string): FeatureManagerError =>
  new FeatureManagerError({ code: ERROR_CODES.conflict, message })

export async function removeProjectWorktree(props: {
  root: string
  workspaceId: string
}) {
  const { workspaces } = await listProjectWorkspaces({ root: props.root })
  const workspace = workspaces.find((item) => item.id === props.workspaceId)
  if (!workspace) throw conflict('This workspace is no longer available.')
  if (workspace.main) throw conflict('The main project checkout cannot be removed.')
  const managed = relative(
    resolve(props.root, '.feature-manager', 'worktrees'),
    resolve(workspace.path),
  )
  if (managed && managed !== '..' && !managed.startsWith(`..${sep}`)) {
    const parts = managed.split(sep)
    if (parts.length !== 2)
      throw conflict('This managed worktree cannot be removed here.')
    const [featureId, owner] = parts
    if (owner !== 'feature') {
      const bundle = await loadFeatureBundle({ root: props.root, featureId })
      const agent = readFeatureAgents({ state: bundle.state }).agents.find(
        (item) => item.id === owner,
      )
      if (!agent?.worktreeBranch || agent.worktreeBranch !== workspace.branch)
        throw conflict('This agent worktree must be removed through its agent.')
      const result = await pruneMergedWorktrees({
        root: props.root,
        featureId,
        agentId: owner,
      })
      const entry = result.entries.find(
        (item) => item.agentId === owner && item.branch === workspace.branch,
      )
      if (!entry || entry.outcome !== 'removed')
        throw conflict(
          entry?.reason ?? 'This agent worktree must be removed through its agent.',
        )
      return { removed: true }
    }
    const bundle = await loadFeatureBundle({ root: props.root, featureId })
    if (!bundle.state.archive?.archivedAt)
      throw conflict('Archive the feature before removing its shared workspace.')
  }
  try {
    const status = await git('git', [
      '-C',
      workspace.path,
      'status',
      '--porcelain',
      '--untracked-files=all',
    ])
    if (status.stdout.trim())
      throw conflict(
        'This worktree has uncommitted changes. Commit or move them before removing it.',
      )
    await git('git', ['-C', props.root, 'worktree', 'remove', workspace.path])
  } catch (error) {
    if (error instanceof FeatureManagerError) throw error
    throw conflict(
      error instanceof Error
        ? `Could not remove worktree: ${error.message}`
        : 'Could not remove worktree.',
    )
  }
  return { removed: true }
}
