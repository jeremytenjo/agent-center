import { resolveHighRiskPaths } from '../../core/tasks/deriveTaskRisk/deriveTaskRisk'
import { buildTaskContext } from '../../core/context/buildTaskContext/buildTaskContext'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'

import { resolveWorktreeRoot } from './common'

import { bulletList, section } from '../output/output'

import type { CommandContext, CommandResult } from './types'
import { resolveTaskBundle } from './taskCommandArgs/taskCommandArgs'
import { runTaskQueryCommand } from './taskQueryCommands/taskQueryCommands'
import { runTaskActionCommand } from './taskActionCommands/taskActionCommands'

export async function runTaskCommand(props: CommandContext): Promise<CommandResult> {
  const action = props.args.positionals[1]
  const query = await runTaskQueryCommand(props, action)
  if (query) return query

  const taskId = props.args.positionals[2]
  if (!taskId) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `A task id is required for ac task ${action ?? '(missing)'}.`,
    })
  }
  const resolved = await resolveTaskBundle({ root: props.root, args: props.args, taskId })
  const worktreeRoot = resolveWorktreeRoot({ root: props.root, cwd: props.cwd })
  const result = await runTaskActionCommand(props, action, {
    taskId,
    resolved,
    worktreeRoot,
  })
  if (result) return result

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
    highRiskPaths: await resolveHighRiskPaths({ root: props.root }),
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
