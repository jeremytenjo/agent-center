import type { FeatureDefinition } from '../../../../schemas/feature.schema'
import type { TaskState } from '../../../../schemas/state.schema'
import type { Autonomy } from '../../../approvals/approvalAuthority/approvalAuthority'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import { resolveFeaturesRoot } from '../../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { inspectTaskScope } from '../../inspectTaskScope/inspectTaskScope'
import {
  classifyOutOfScopeFiles,
  effectiveTaskFiles,
  extendTaskScope,
} from '../../taskScopeExtensions/taskScopeExtensions'

type Task = FeatureDefinition['tasks'][number]

/**
 * Check a completing task's changes against its scope. Files another task owns
 * are refused. Other files join the task's scope when the project leaves scope
 * to agents; otherwise they wait for the person (`pending`), who allows them
 * from the chat.
 */
export async function settleCompletionScope(props: {
  feature: FeatureDefinition
  task: Task
  current: TaskState
  root?: string
  worktreeRoot?: string
  autonomy: Autonomy
  agent: string
  at: string
}): Promise<{
  scope?: ReturnType<typeof inspectTaskScope>
  taskState: TaskState
  pending?: string[]
}> {
  const { task, current } = props
  const scopeRoot = props.worktreeRoot ?? props.root
  if (!scopeRoot) return { taskState: current }
  const scope = inspectTaskScope({
    root: scopeRoot,
    files: effectiveTaskFiles({ task, taskState: current }),
    featureId: props.feature.id,
    featuresPath: (await resolveFeaturesRoot({ root: props.root ?? scopeRoot }))
      .featuresPath,
    ...(current.baseRevision ? { baseRevision: current.baseRevision } : {}),
    ...(current.claimChangedFiles
      ? { claimChangedFiles: current.claimChangedFiles }
      : {}),
  })
  if (!scope.outOfScopeFiles.length) return { scope, taskState: current }
  const { addable, ownedElsewhere } = classifyOutOfScopeFiles({
    feature: props.feature,
    taskId: task.id,
    paths: scope.outOfScopeFiles,
  })
  if (ownedElsewhere.length > 0)
    throw new AgentCenterError({
      code: ERROR_CODES.taskScopeViolation,
      message: `Task ${task.id} changed files other tasks own: ${ownedElsewhere
        .map((item) => `${item.path} (${item.taskId})`)
        .join(', ')}. Move those changes to the owning task or revert them.`,
      details: {
        taskId: task.id,
        ownedElsewhere,
        outOfScopeFiles: scope.outOfScopeFiles,
      },
    })
  if (props.autonomy.scope === 'agent')
    return {
      scope,
      taskState: extendTaskScope({
        taskState: current,
        paths: addable,
        addedBy: props.agent,
        actor: 'agent',
        at: props.at,
      }),
    }
  return {
    scope,
    taskState: { ...current, scopeRequest: { paths: addable, requestedAt: props.at } },
    pending: addable,
  }
}
