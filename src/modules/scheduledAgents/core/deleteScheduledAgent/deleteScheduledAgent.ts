import { rm } from 'node:fs/promises'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { gitFailureMessage, runGit } from '../../../../core/git/runGit/runGit'
import {
  scheduledAgentFolder,
  scheduledAgentMemoryFolder,
} from '../scheduledAgentPaths/scheduledAgentPaths'
import { mutateScheduledAgentState } from '../scheduledAgentState/scheduledAgentState'

/**
 * Deletes a Scheduled agent so it never runs again: its tracked folder (TASK.md
 * and schedule.json), committed on its own so other Macs stop too, its local
 * memory and its pause state. Run history and conversations stay.
 */
export async function deleteScheduledAgent(props: {
  root: string
  id: string
}): Promise<{ committed: boolean }> {
  const { folder, relative } = await scheduledAgentFolder(props)
  const tracked = await runGit({
    root: props.root,
    args: ['ls-files', '--', relative],
    isolateEnv: true,
  })
  await rm(folder, { recursive: true, force: true })
  await rm(scheduledAgentMemoryFolder(props).folder, { recursive: true, force: true })
  await mutateScheduledAgentState({
    root: props.root,
    mutate: (state) => {
      delete state.agents[props.id]
    },
  })
  if (!tracked.ok || !tracked.stdout.trim()) return { committed: false }
  // A pathspec commits only this folder, leaving anything else staged alone.
  const commit = await runGit({
    root: props.root,
    args: ['commit', '-m', `chore(scheduled): remove ${props.id}`, '--', relative],
    isolateEnv: true,
  })
  if (!commit.ok)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Deleted ${relative}, so it no longer runs on this Mac, but committing the deletion failed: ${gitFailureMessage(commit)}`,
    })
  return { committed: true }
}
