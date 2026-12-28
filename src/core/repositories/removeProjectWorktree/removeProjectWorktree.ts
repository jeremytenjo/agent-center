import { projectDataDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'
import { relative, resolve, sep } from 'node:path'

import { runGitOrThrow } from '../../git/runGit/runGit'
import { ERROR_CODES, AgentCenterError } from '../../errors/AgentCenterError'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { readFeatureAgents } from '../../agents/featureAgents/featureAgentStore/featureAgentStore'
import { listProjectWorkspaces } from '../listProjectWorkspaces/listProjectWorkspaces'
import { pruneMergedWorktrees } from '../pruneMergedWorktrees/pruneMergedWorktrees'

const conflict = (message: string): AgentCenterError =>
  new AgentCenterError({ code: ERROR_CODES.conflict, message })

export async function removeProjectWorktree(props: {
  root: string
  workspaceId: string
}) {
  const { workspaces } = await listProjectWorkspaces({ root: props.root })
  const workspace = workspaces.find((item) => item.id === props.workspaceId)
  if (!workspace) throw conflict('This workspace is no longer available.')
  if (workspace.main) throw conflict('The main project checkout cannot be removed.')
  const managed = relative(
    resolve(projectDataDirectory({ root: props.root }), 'worktrees'),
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
    await runGitOrThrow({
      root: props.root,
      args: ['worktree', 'remove', '--force', workspace.path],
    })
  } catch (error) {
    if (error instanceof AgentCenterError) throw error
    throw conflict(
      error instanceof Error
        ? `Could not remove worktree: ${error.message}`
        : 'Could not remove worktree.',
    )
  }
  return { removed: true }
}
