import {
  resolveTaskBundle,
  requireString,
  optionalRevision,
} from '../taskCommandArgs/taskCommandArgs'
import { resolveWorktreeRoot } from '../common'
import type { CommandContext, CommandResult } from '../types'
import { getStringFlag, getBooleanFlag } from '../../parseArgs/parseArgs'
import {
  claimTask,
  releaseTask,
} from '../../../core/tasks/taskLifecycle/taskClaims/taskClaims'
import { completeTask } from '../../../core/tasks/taskLifecycle/taskLifecycle'
import {
  blockTask,
  unblockTask,
} from '../../../core/tasks/taskLifecycle/taskBlocking/taskBlocking'
import {
  startReview,
  reworkTask,
  reopenTask,
} from '../../../core/tasks/taskLifecycle/taskReview/taskReview'
import { verifyTask } from '../../../core/tasks/verifyTask/verifyTask'
import { withApprovalAuthority } from '../../../core/approvals/approvalAuthority/approvalAuthority'

type TaskCommandTarget = {
  taskId: string
  resolved: Awaited<ReturnType<typeof resolveTaskBundle>>
  worktreeRoot: ReturnType<typeof resolveWorktreeRoot>
}

/** Task commands that change one task's state. */
export async function runTaskActionCommand(
  props: CommandContext,
  action: string | undefined,
  target: TaskCommandTarget,
): Promise<CommandResult | null> {
  const { taskId, resolved } = target
  const bundle = resolved.bundle
  if (action === 'claim') return runTaskActionClaim({ props, target })

  if (action === 'complete') return runTaskActionComplete({ props, target })

  if (action === 'release') return runTaskActionRelease({ props, target })

  if (action === 'block') return runTaskActionBlock({ props, target })

  if (action === 'unblock') return runTaskActionUnblock({ props, target })

  if (action === 'start-review') {
    const reviewer = requireString({
      args: props.args,
      name: 'by',
      hint: 'Name the reviewer.',
    })
    const result = await startReview({
      root: props.root,
      feature: bundle.feature,
      stateFile: bundle.stateFile,
      taskId,
      reviewer,
      ...(getStringFlag({ args: props.args, name: 'session' })
        ? { session: getStringFlag({ args: props.args, name: 'session' }) }
        : {}),
      ...(optionalRevision(props.args) !== undefined
        ? { expectedRevision: optionalRevision(props.args) }
        : {}),
    })
    return {
      data: {
        featureId: resolved.featureId,
        taskId,
        status: result.taskState.status,
        reviewer,
        revision: result.state.revision,
      },
      human: `Task ${taskId} is in review by ${reviewer}.`,
    }
  }

  if (action === 'rework') {
    const reviewer = requireString({
      args: props.args,
      name: 'by',
      hint: 'Name the reviewer.',
    })
    const reason = requireString({
      args: props.args,
      name: 'reason',
      hint: 'Explain what must change.',
    })
    const result = await reworkTask({
      root: props.root,
      feature: bundle.feature,
      stateFile: bundle.stateFile,
      taskId,
      reviewer,
      reason,
      ...(optionalRevision(props.args) !== undefined
        ? { expectedRevision: optionalRevision(props.args) }
        : {}),
    })
    return {
      data: {
        featureId: resolved.featureId,
        taskId,
        status: result.taskState.status,
        reason,
        revision: result.state.revision,
      },
      human: `Task ${taskId} returned for changes: ${reason}`,
    }
  }

  if (action === 'reopen') {
    const actor = requireString({
      args: props.args,
      name: 'by',
      hint: 'Name the person reopening the task.',
    })
    const reason = requireString({
      args: props.args,
      name: 'reason',
      hint: 'Explain why the completed work is invalidated, for example a plan change.',
    })
    // --agent-approved reopens on the agent's own authority, which the
    // project's autonomy (reopen) or a hand-off from the person must allow.
    const result = await withApprovalAuthority({
      root: props.root,
      featureId: resolved.featureId,
      approver: {
        by: actor,
        actor: getBooleanFlag({ args: props.args, name: 'agent-approved' })
          ? 'agent'
          : 'human',
      },
      kind: 'reopen',
      target: taskId,
      run: () =>
        reopenTask({
          root: props.root,
          feature: bundle.feature,
          stateFile: bundle.stateFile,
          taskId,
          actor,
          reason,
          ...(optionalRevision(props.args) !== undefined
            ? { expectedRevision: optionalRevision(props.args) }
            : {}),
        }),
    })
    return {
      data: {
        featureId: resolved.featureId,
        taskId,
        status: result.taskState.status,
        reason,
        revision: result.state.revision,
      },
      human: `Task ${taskId} reopened for changes: ${reason}`,
    }
  }

  if (action === 'verify') return runTaskActionVerify({ props, target })
  return null
}

async function runTaskActionClaim({
  props,
  target,
}: {
  props: CommandContext
  target: TaskCommandTarget
}): Promise<CommandResult> {
  const { taskId, resolved, worktreeRoot } = target
  const bundle = resolved.bundle
  const agent = requireString({
    args: props.args,
    name: 'agent',
    hint: 'Name the claiming agent.',
  })
  const session = getStringFlag({ args: props.args, name: 'session' })
  const model = getStringFlag({ args: props.args, name: 'model' })
  const provider = getStringFlag({ args: props.args, name: 'provider' })
  const result = await claimTask({
    feature: bundle.feature,
    stateFile: bundle.stateFile,
    planVersion: bundle.planVersion,
    taskId,
    agent,
    root: props.root,
    ...(worktreeRoot ? { worktreeRoot } : {}),
    ...(session ? { session } : {}),
    ...(model ? { model } : {}),
    ...(provider ? { provider } : {}),
    ...(optionalRevision(props.args) !== undefined
      ? { expectedRevision: optionalRevision(props.args) }
      : {}),
  })
  return {
    data: {
      featureId: resolved.featureId,
      taskId,
      status: result.taskState.status,
      claimedBy: result.taskState.claimedBy,
      session: result.session,
      planVersion: bundle.planVersion,
      revision: result.state.revision,
    },
    human: `Claimed ${taskId} for ${agent}. Session: ${result.session}. Plan: ${bundle.planVersion}. State revision ${result.state.revision}.`,
  }
}

async function runTaskActionComplete({
  props,
  target,
}: {
  props: CommandContext
  target: TaskCommandTarget
}): Promise<CommandResult> {
  const { taskId, resolved, worktreeRoot } = target
  const bundle = resolved.bundle
  const agent = requireString({
    args: props.args,
    name: 'agent',
    hint: 'Name the implementing agent.',
  })
  const session = requireString({
    args: props.args,
    name: 'session',
    hint: 'Use the session returned by ac task claim.',
  })
  const note = getStringFlag({ args: props.args, name: 'note' })
  const result = await completeTask({
    feature: bundle.feature,
    stateFile: bundle.stateFile,
    planVersion: bundle.planVersion,
    taskId,
    agent,
    session,
    root: props.root,
    ...(worktreeRoot ? { worktreeRoot } : {}),
    ...(note ? { note } : {}),
    ...(optionalRevision(props.args) !== undefined
      ? { expectedRevision: optionalRevision(props.args) }
      : {}),
  })
  return {
    data: {
      featureId: resolved.featureId,
      taskId,
      status: result.taskState.status,
      revision: result.state.revision,
    },
    human: `Task ${taskId} marked implemented. It is not verified. Scope check: ${result.scope?.checked ? `${result.scope.changedFiles.length} changed file(s), no out-of-scope files` : 'not available (not a git worktree)'}. State revision ${result.state.revision}.`,
  }
}

async function runTaskActionRelease({
  props,
  target,
}: {
  props: CommandContext
  target: TaskCommandTarget
}): Promise<CommandResult> {
  const { taskId, resolved } = target
  const bundle = resolved.bundle
  const agent = requireString({
    args: props.args,
    name: 'agent',
    hint: 'Name the agent releasing the claim.',
  })
  const session = requireString({
    args: props.args,
    name: 'session',
    hint: 'Provide the claim session.',
  })
  const result = await releaseTask({
    root: props.root,
    feature: bundle.feature,
    stateFile: bundle.stateFile,
    taskId,
    agent,
    session,
    ...(getStringFlag({ args: props.args, name: 'reason' })
      ? { reason: getStringFlag({ args: props.args, name: 'reason' }) }
      : {}),
    force: getBooleanFlag({ args: props.args, name: 'force' }),
    ...(optionalRevision(props.args) !== undefined
      ? { expectedRevision: optionalRevision(props.args) }
      : {}),
  })
  return {
    data: {
      featureId: resolved.featureId,
      taskId,
      status: result.taskState.status,
      revision: result.state.revision,
    },
    human: `Released claim on ${taskId}. Status is now ${result.taskState.status}.`,
  }
}

async function runTaskActionBlock({
  props,
  target,
}: {
  props: CommandContext
  target: TaskCommandTarget
}): Promise<CommandResult> {
  const { taskId, resolved } = target
  const bundle = resolved.bundle
  const agent = requireString({
    args: props.args,
    name: 'agent',
    hint: 'Name the agent recording the blocker.',
  })
  const reason = requireString({
    args: props.args,
    name: 'reason',
    hint: 'Explain why the task is blocked.',
  })
  const result = await blockTask({
    root: props.root,
    feature: bundle.feature,
    stateFile: bundle.stateFile,
    taskId,
    agent,
    reason,
    ...(getStringFlag({ args: props.args, name: 'session' })
      ? { session: getStringFlag({ args: props.args, name: 'session' }) }
      : {}),
    ...(optionalRevision(props.args) !== undefined
      ? { expectedRevision: optionalRevision(props.args) }
      : {}),
  })
  return {
    data: {
      featureId: resolved.featureId,
      taskId,
      status: result.taskState.status,
      reason,
      revision: result.state.revision,
    },
    human: `Blocked ${taskId}: ${reason}`,
  }
}

async function runTaskActionUnblock({
  props,
  target,
}: {
  props: CommandContext
  target: TaskCommandTarget
}): Promise<CommandResult> {
  const { taskId, resolved } = target
  const bundle = resolved.bundle
  const agent = requireString({
    args: props.args,
    name: 'agent',
    hint: 'Name the agent unblocking the task.',
  })
  const result = await unblockTask({
    root: props.root,
    feature: bundle.feature,
    stateFile: bundle.stateFile,
    taskId,
    agent,
    ...(getStringFlag({ args: props.args, name: 'reason' })
      ? { reason: getStringFlag({ args: props.args, name: 'reason' }) }
      : {}),
    ...(optionalRevision(props.args) !== undefined
      ? { expectedRevision: optionalRevision(props.args) }
      : {}),
  })
  return {
    data: {
      featureId: resolved.featureId,
      taskId,
      status: result.taskState.status,
      revision: result.state.revision,
    },
    human: `Unblocked ${taskId}. Status is now ${result.taskState.status}.`,
  }
}

async function runTaskActionVerify({
  props,
  target,
}: {
  props: CommandContext
  target: TaskCommandTarget
}): Promise<CommandResult> {
  const { taskId, resolved, worktreeRoot } = target
  const bundle = resolved.bundle
  const reviewer = requireString({
    args: props.args,
    name: 'by',
    hint: 'Name the reviewer.',
  })
  const note = getStringFlag({ args: props.args, name: 'note' })
  const reviewerModel = getStringFlag({ args: props.args, name: 'model' })
  const reviewerProvider = getStringFlag({ args: props.args, name: 'provider' })
  const result = await verifyTask({
    feature: bundle.feature,
    stateFile: bundle.stateFile,
    planVersion: bundle.planVersion,
    taskId,
    reviewer,
    root: props.root,
    ...(worktreeRoot ? { worktreeRoot } : {}),
    ...(reviewerModel ? { reviewerModel } : {}),
    ...(reviewerProvider ? { reviewerProvider } : {}),
    ...(note ? { note } : {}),
    allowSelfReview: getBooleanFlag({ args: props.args, name: 'allow-self-review' }),
    ...(optionalRevision(props.args) !== undefined
      ? { expectedRevision: optionalRevision(props.args) }
      : {}),
  })
  return {
    data: {
      featureId: resolved.featureId,
      taskId,
      status: result.taskState.status,
      reviewer,
      scope: result.scope,
      revision: result.state.revision,
    },
    human: `Verified ${taskId} by ${reviewer}. Scope check: ${result.scope?.checked ? 'passed' : 'not available (not a git worktree)'}. State revision ${result.state.revision}.`,
  }
}
