import { buildTaskContext } from '../../core/context/buildTaskContext/buildTaskContext'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import { discoverFeatures } from '../../core/features/discoverFeatures/discoverFeatures'
import { loadFeatureBundle } from '../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveWorktreeRoot } from './common'
import { completeTask } from '../../core/tasks/taskLifecycle/taskLifecycle'
import { verifyTask } from '../../core/tasks/verifyTask/verifyTask'
import {
  reopenTask,
  reworkTask,
  startReview,
} from '../../core/tasks/taskLifecycle/taskReview/taskReview'
import {
  blockTask,
  unblockTask,
} from '../../core/tasks/taskLifecycle/taskBlocking/taskBlocking'
import {
  claimTask,
  recoverStaleClaims,
  releaseTask,
} from '../../core/tasks/taskLifecycle/taskClaims/taskClaims'
import { validateFeature } from '../../core/validation/validateFeature/validateFeature'
import { getBooleanFlag, getStringFlag, type ParsedArgs } from '../parseArgs/parseArgs'
import { bulletList, formatTable, section } from '../output/output'

import type { CommandContext, CommandResult } from './types'

function requireString(props: { args: ParsedArgs; name: string; hint: string }): string {
  const value = getStringFlag({ args: props.args, name: props.name })
  if (!value?.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `Missing --${props.name}. ${props.hint}`,
    })
  }
  return value
}

function optionalRevision(args: ParsedArgs): number | undefined {
  const raw = getStringFlag({ args, name: 'expected-revision' })
  if (!raw) return undefined
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `--expected-revision must be a non-negative integer, received ${raw}.`,
    })
  }
  return value
}

async function loadBundleForFeature(props: {
  root: string
  featureId: string
}): Promise<Awaited<ReturnType<typeof loadFeatureBundle>>> {
  return loadFeatureBundle({ root: props.root, featureId: props.featureId })
}

async function resolveTaskBundle(props: {
  root: string
  args: ParsedArgs
  taskId: string
}): Promise<{
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
  featureId: string
}> {
  const requestedFeature = getStringFlag({ args: props.args, name: 'feature' })
  if (requestedFeature) {
    const bundle = await loadBundleForFeature({
      root: props.root,
      featureId: requestedFeature,
    })
    if (!bundle.feature.tasks.some((task) => task.id === props.taskId)) {
      throw new AgentCenterError({
        code: ERROR_CODES.taskNotFound,
        message: `Task ${props.taskId} does not exist in feature ${requestedFeature}.`,
      })
    }
    return { bundle, featureId: requestedFeature }
  }

  const discovery = await discoverFeatures({ root: props.root })
  const matches = discovery.features.filter((feature) =>
    feature.tasks.some((task) => task.id === props.taskId),
  )
  if (matches.length === 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.taskNotFound,
      message: `Task ${props.taskId} was not found in any feature. Pass --feature <feature-id> if the repository has multiple features.`,
    })
  }
  if (matches.length > 1) {
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: `Task ${props.taskId} exists in multiple features: ${matches.map((feature) => feature.id).join(', ')}. Pass --feature.`,
    })
  }
  return {
    bundle: await loadBundleForFeature({ root: props.root, featureId: matches[0].id }),
    featureId: matches[0].id,
  }
}

export async function runTaskCommand(props: CommandContext): Promise<CommandResult> {
  const action = props.args.positionals[1]

  if (action === 'list' || action === 'ready') {
    const featureId =
      props.args.positionals[2] ?? getStringFlag({ args: props.args, name: 'feature' })
    if (!featureId) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'A feature id is required. Example: ac task list user-onboarding',
      })
    }
    const bundle = await loadBundleForFeature({ root: props.root, featureId })
    const validation = validateFeature({
      feature: bundle.feature,
      state: bundle.state,
      planVersion: bundle.planVersion,
      loaderDiagnostics: bundle.diagnostics,
    })
    const tasks =
      action === 'ready' ? validation.readiness.readyTasks : validation.readiness.tasks
    const table = formatTable({
      headers: ['ID', 'STATUS', 'READY', 'PARALLEL', 'TITLE'],
      rows: tasks.map((task) => [
        task.task.id,
        task.effectiveStatus,
        task.ready ? 'yes' : 'no',
        task.parallelizable ? 'yes' : 'no',
        task.task.title,
      ]),
    })
    return {
      data:
        action === 'ready'
          ? {
              featureId,
              planVersion: bundle.planVersion,
              approved: validation.planApproval.approved,
              ready: validation.readiness.readyTasks.map((task) => ({
                id: task.task.id,
                title: task.task.title,
                status: task.effectiveStatus,
                parallelizable: task.parallelizable,
                dependencies: task.dependencies,
                blockers: task.blockers,
              })),
              parallelizable: validation.readiness.parallelizableTasks.map(
                (task) => task.task.id,
              ),
              progress: validation.progress,
            }
          : {
              featureId,
              planVersion: bundle.planVersion,
              approved: validation.planApproval.approved,
              tasks: validation.readiness.tasks,
              progress: validation.progress,
            },
      human: [
        `${bundle.feature.title} (${featureId})  plan ${bundle.planVersion}  approved=${validation.planApproval.approved}`,
        `Verified ${validation.progress.verified}/${validation.progress.total} (${validation.progress.percentVerified}%)`,
        '',
        tasks.length === 0 ? 'No tasks match.' : table,
        action === 'ready'
          ? `\nParallelizable: ${bulletList({
              items: validation.readiness.parallelizableTasks.map((task) => task.task.id),
              empty: '(none)',
            })}`
          : '',
      ].join('\n'),
    }
  }

  if (action === 'show') {
    const taskId = props.args.positionals[2]
    if (!taskId) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          'A task id is required. Example: ac task show T-02 --feature user-onboarding',
      })
    }
    const resolved = await resolveTaskBundle({
      root: props.root,
      args: props.args,
      taskId,
    })
    const validation = validateFeature({
      feature: resolved.bundle.feature,
      state: resolved.bundle.state,
      planVersion: resolved.bundle.planVersion,
      loaderDiagnostics: resolved.bundle.diagnostics,
    })
    const readiness = validation.readiness.tasks.find((task) => task.task.id === taskId)
    if (!readiness) {
      throw new AgentCenterError({
        code: ERROR_CODES.taskNotFound,
        message: `Task ${taskId} does not exist in feature ${resolved.featureId}.`,
      })
    }
    return {
      data: {
        featureId: resolved.featureId,
        planVersion: resolved.bundle.planVersion,
        task: readiness.task,
        state: readiness.state,
        effectiveStatus: readiness.effectiveStatus,
        ready: readiness.ready,
        parallelizable: readiness.parallelizable,
        dependencies: readiness.dependencies,
        blockers: readiness.blockers,
        staleClaim: readiness.staleClaim,
        planConflict: readiness.planConflict,
      },
      human: [
        `${readiness.task.id}  ${readiness.task.title}`,
        `Status: ${readiness.effectiveStatus}  Ready: ${readiness.ready ? 'yes' : 'no'}  Parallelizable: ${readiness.parallelizable ? 'yes' : 'no'}`,
        `Feature: ${resolved.featureId}  Plan: ${resolved.bundle.planVersion}`,
        '',
        section({ title: 'Description', body: readiness.task.description }),
        '',
        section({
          title: 'Dependencies',
          body: bulletList({
            items: readiness.dependencies.map(
              (dependency) =>
                `${dependency.id} (${dependency.status}) ${dependency.title}`,
            ),
            empty: '(none)',
          }),
        }),
        '',
        section({
          title: 'Blockers',
          body: bulletList({
            items: readiness.blockers.map(
              (blocker) => `${blocker.code}: ${blocker.message}`,
            ),
            empty: '(none)',
          }),
        }),
        '',
        `Claimed by: ${readiness.state.claimedBy ?? '(nobody)'}${
          readiness.state.claimSession ? ` / ${readiness.state.claimSession}` : ''
        }`,
        `Files: ${bulletList({
          items: readiness.task.files.map((file) => `${file.operation} ${file.path}`),
          empty: '(none)',
        })}`,
      ].join('\n'),
    }
  }

  if (action === 'recover') {
    const featureId =
      props.args.positionals[2] ?? getStringFlag({ args: props.args, name: 'feature' })
    if (!featureId) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message:
          'A feature id is required. Example: ac task recover user-onboarding --older-than-minutes 60 --agent codex',
      })
    }
    const bundle = await loadBundleForFeature({ root: props.root, featureId })
    const agent = requireString({
      args: props.args,
      name: 'agent',
      hint: 'Name the recovering agent.',
    })
    const minutesRaw =
      getStringFlag({ args: props.args, name: 'older-than-minutes' }) ?? '60'
    const olderThanMinutes = Number(minutesRaw)
    if (!Number.isFinite(olderThanMinutes) || olderThanMinutes < 0) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: '--older-than-minutes must be a non-negative number.',
      })
    }
    const result = await recoverStaleClaims({
      root: props.root,
      feature: bundle.feature,
      stateFile: bundle.stateFile,
      olderThanMinutes,
      agent,
      ...(optionalRevision(props.args) !== undefined
        ? { expectedRevision: optionalRevision(props.args) }
        : {}),
    })
    return {
      data: {
        featureId,
        recoveredTaskIds: result.recoveredTaskIds,
        revision: result.state.revision,
      },
      human:
        result.recoveredTaskIds.length === 0
          ? 'No stale claims found.'
          : `Recovered stale claims: ${result.recoveredTaskIds.join(', ')}. State revision ${result.state.revision}.`,
    }
  }

  const taskId = props.args.positionals[2]
  if (!taskId) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `A task id is required for ac task ${action ?? '(missing)'}.`,
    })
  }
  const resolved = await resolveTaskBundle({ root: props.root, args: props.args, taskId })
  const bundle = resolved.bundle
  const worktreeRoot = resolveWorktreeRoot({ root: props.root, cwd: props.cwd })

  if (action === 'claim') {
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

  if (action === 'complete') {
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

  if (action === 'release') {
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

  if (action === 'block') {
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

  if (action === 'unblock') {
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
    const result = await reopenTask({
      root: props.root,
      feature: bundle.feature,
      stateFile: bundle.stateFile,
      taskId,
      actor,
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
      human: `Task ${taskId} reopened for changes: ${reason}`,
    }
  }

  if (action === 'verify') {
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

  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `Unknown task command: ${action ?? '(missing)'}. Try: list, ready, show, claim, complete, release, block, unblock, start-review, rework, verify, recover.`,
  })
}

export async function runContextCommand(props: CommandContext): Promise<CommandResult> {
  const taskId = props.args.positionals[1]
  if (!taskId) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'A task id is required. Example: ac context T-02 --feature user-onboarding',
    })
  }
  const resolved = await resolveTaskBundle({ root: props.root, args: props.args, taskId })
  const { context } = buildTaskContext({
    feature: resolved.bundle.feature,
    state: resolved.bundle.state,
    planVersion: resolved.bundle.planVersion,
    taskId,
  })
  return {
    data: { context },
    human: [
      `Task Context Package: ${context.feature.title} / ${context.task.id} ${context.task.title}`,
      `Plan: ${context.generatedFor.planVersion}  Status: ${context.task.status}`,
      '',
      section({ title: 'What to build', body: context.task.description }),
      '',
      section({ title: 'Why it matters', body: context.feature.problem }),
      '',
      section({ title: 'Desired outcome', body: context.feature.desiredOutcome }),
      '',
      section({
        title: 'Acceptance criteria',
        body: bulletList({
          items: context.acceptanceCriteria.map(
            (criterion) => `${criterion.id}: ${criterion.description}`,
          ),
          empty: '(none)',
        }),
      }),
      '',
      section({
        title: 'Files',
        body: bulletList({
          items: context.files.map((file) => `${file.operation} ${file.path}`),
          empty: '(none)',
        }),
      }),
      '',
      section({
        title: 'Dependencies',
        body: bulletList({
          items: context.dependencies.map(
            (dependency) => `${dependency.id} (${dependency.status}) ${dependency.title}`,
          ),
          empty: '(none)',
        }),
      }),
      '',
      section({
        title: 'Blockers',
        body: bulletList({
          items: context.task.blockers.map(
            (blocker) => `${blocker.code}: ${blocker.message}`,
          ),
          empty: '(none)',
        }),
      }),
      '',
      section({
        title: 'Rubric criteria',
        body: bulletList({
          items: context.rubricCriteria.map(
            (item) =>
              `${item.criterion.id}${item.criterion.critical ? ' (critical)' : ''}: ${item.criterion.description}`,
          ),
          empty: '(none)',
        }),
      }),
      '',
      section({
        title: 'Stop policy',
        body: [
          `Risk: ${context.stopPolicy.risk.level}${context.stopPolicy.risk.reasons.length ? ` (${context.stopPolicy.risk.reasons.join(' ')})` : ''}`,
          `Required evaluations: ${context.stopPolicy.requiredEvaluationIds.join(', ') || '(none declared)'}`,
          `Required evidence: ${context.stopPolicy.requiredEvidence.join(', ') || '(none declared)'}`,
          '',
          'Finish when:',
          ...context.stopPolicy.finishWhen.map((item) => `  - ${item}`),
          '',
          'Ask a human when:',
          ...context.stopPolicy.askHumanWhen.map((item) => `  - ${item}`),
          '',
          'Commands:',
          ...Object.values(context.stopPolicy.commands).map((command) => `  ${command}`),
        ].join('\n'),
      }),
    ].join('\n'),
  }
}
