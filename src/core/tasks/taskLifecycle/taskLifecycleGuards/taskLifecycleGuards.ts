import type { TaskStatus, TaskState } from '../../../../schemas/state.schema'
import type { FeatureDefinition } from '../../../../schemas/feature.schema'
import { resolveRepositoryPath } from '../../../repositories/repositoryScanner/scanRepository/scanRepository'
import { stat } from 'node:fs/promises'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'

export const ALLOWED_TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  todo: ['in_progress', 'blocked'],
  in_progress: ['implemented', 'blocked', 'todo'],
  implemented: ['in_review', 'changes_required', 'blocked', 'todo'],
  in_review: ['verified', 'changes_required', 'blocked'],
  verified: [],
  blocked: ['todo', 'in_progress'],
  changes_required: ['in_progress', 'blocked', 'todo'],
}

export async function assertTaskFilesAvailable(props: {
  root: string
  taskId: string
  files: FeatureDefinition['tasks'][number]['files']
}): Promise<void> {
  for (const file of props.files) {
    if (file.operation === 'create') continue
    const resolved = await resolveRepositoryPath({
      root: props.root,
      path: file.path,
    })
    const info = await stat(resolved.absolutePath).catch(() => null)
    if (!info?.isFile()) {
      throw new AgentCenterError({
        code: ERROR_CODES.taskNotReady,
        message: `Task ${props.taskId} cannot be claimed: ${file.operation} file ${file.path} does not exist.`,
        details: {
          taskId: props.taskId,
          path: file.path,
          operation: file.operation,
        },
      })
    }
  }
}

export function assertClaimOwner(props: {
  taskState: TaskState
  taskId: string
  agent: string
  session: string
  force?: boolean
}): void {
  if (props.force) return
  if (
    props.taskState.claimedBy !== props.agent ||
    props.taskState.claimSession !== props.session
  ) {
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: `Task ${props.taskId} is claimed by ${props.taskState.claimedBy ?? 'nobody'} (${props.taskState.claimSession ?? 'no session'}), not ${props.agent} (${props.session}).`,
      details: {
        taskId: props.taskId,
        claimedBy: props.taskState.claimedBy,
        claimSession: props.taskState.claimSession,
      },
    })
  }
}
