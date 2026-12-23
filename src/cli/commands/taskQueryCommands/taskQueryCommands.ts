import type { CommandContext, CommandResult } from '../types'
import { getStringFlag } from '../../parseArgs/parseArgs'
import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'
import {
  loadBundleForFeature,
  resolveTaskBundle,
  requireString,
  optionalRevision,
} from '../taskCommandArgs/taskCommandArgs'
import { validateFeature } from '../../../core/validation/validateFeature/validateFeature'
import { formatTable, bulletList, section } from '../../output/output'
import { recoverStaleClaims } from '../../../core/tasks/taskLifecycle/taskClaims/taskClaims'

/** Task commands that read or recover state without naming one task. */
export async function runTaskQueryCommand(
  props: CommandContext,
  action: string | undefined,
): Promise<CommandResult | null> {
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
  return null
}
