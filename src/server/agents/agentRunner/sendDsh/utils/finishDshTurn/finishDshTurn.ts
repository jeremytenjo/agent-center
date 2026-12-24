import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { claudeSignInRequiredMessage } from '../../../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import { isClaudeSignInFailure } from '../../../../claudeStream/claudeStream'
import { failedTurnMessages } from '../../../../providerEvents/providerEvents'
import {
  appendWorkingTreeChanges,
  turnFileChanges,
} from '../../../../gitChanges/gitChanges'
import { planFileChanges } from '../../../utils/planFileChanges/planFileChanges'
import { rm } from 'node:fs/promises'
import { noteFeatureAgentActivity } from '../../../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { setFeatureAgentDshSession } from '../../../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { type DshJob } from '../../../agentRunnerTypes'
import type { DshTurn, SendDshArgs } from '../prepareDshTurn/prepareDshTurn'
import type { StartedDshProcess } from '../startDshProcess/startDshProcess'

/** What a turn's finish and event handlers share while it runs. */
export type DshTurnState = {
  finished: boolean
  sessionWrite: Promise<void>
  turnDirectories: string[]
}

export type DshTurnResult = {
  text?: string
  error?: string
  terminal?: 'completed' | 'failed' | 'interrupted'
}

/**
 * Ends a turn once: frees the process, removes its folders, retries a broken
 * DeepSeek session once with a new one, records file changes and activity,
 * and appends the reply or the failure to the conversation.
 */
export async function finishDshTurn(props: {
  context: AgentRunnerContext
  turn: DshTurn
  job: DshJob
  started: StartedDshProcess
  state: DshTurnState
  result: DshTurnResult
  retry: (args: SendDshArgs) => Promise<unknown>
}): Promise<void> {
  const { job, started, state } = props
  let result = props.result
  const {
    args,
    runtime,
    sessionId,
    runtimeRoot,
    activity,
    startRevision,
    changesBaseline,
  } = props.turn
  const { appendMessages } = props.context
  const root = props.context.props.root
  if (state.finished) return
  state.finished = true
  job.progress = ''
  // The warm process is free for the next turn; per-turn files go.
  started.end()
  await Promise.all(
    state.turnDirectories.map((directory) =>
      rm(directory, { recursive: true, force: true }).catch(() => undefined),
    ),
  )
  await state.sessionWrite
  if (result.error && runtime === 'claude' && isClaudeSignInFailure(result.error))
    result = { error: claudeSignInRequiredMessage }
  if (
    !job.stopped &&
    !args.retry &&
    runtime === 'dsh' &&
    sessionId &&
    result.error?.includes('flush on a closed handle')
  ) {
    activity.finish({ status: 'failed' })
    try {
      await setFeatureAgentDshSession({
        root,
        featureId: args.featureId,
        agentId: args.agent.id,
      })
      job.busy = false
      await props.retry({
        ...args,
        agent: { ...args.agent, dshSessionId: undefined },
        retry: true,
      })
      return
    } catch (error) {
      result = {
        error:
          error instanceof Error
            ? error.message
            : 'Could not restart the DeepSeek session.',
      }
    }
  }
  if (!job.stopped)
    await appendWorkingTreeChanges({
      root: runtimeRoot,
      activities: job.providerActivities,
      baseline: changesBaseline,
      ...(startRevision ? { revision: startRevision } : {}),
    }).catch(() => undefined)
  activity.finish({
    status: job.stopped
      ? 'interrupted'
      : (result.terminal ?? (result.error ? 'failed' : 'completed')),
    observedTurn: result.terminal === 'completed',
    changes: job.stopped ? undefined : turnFileChanges(job.providerActivities).length,
  })
  job.busy = false
  const directPlanEdits =
    job.stopped || runtimeRoot === root
      ? []
      : await planFileChanges({ root: runtimeRoot, featureId: args.featureId })
  if (!job.stopped && directPlanEdits.length > 0) {
    await appendMessages({
      featureId: args.featureId,
      agentId: args.agent.id,
      messages: [
        {
          role: 'error',
          text: `Plan files were edited without Agent Center: ${directPlanEdits.join(', ')}. Use "$AC_CLI decision ..." so validation, the revision lock, and approvals stay correct.`,
        },
      ],
    }).catch(() => undefined)
  }
  if (!job.stopped) {
    // Record activity first so the visible message is the final write; tests
    // and the UI can treat it as the completion signal.
    await noteFeatureAgentActivity({
      root: root,
      featureId: args.featureId,
      agentId: args.agent.id,
      role: result.error ? 'error' : 'agent',
      text: result.error ?? result.text,
    }).catch(() => undefined)
    const messages = result.error
      ? failedTurnMessages({
          activities: job.providerActivities,
          text: result.text,
          error: result.error,
          errorMessage: { role: 'error', text: result.error },
        }).messages
      : result.text?.trim()
        ? [{ role: 'agent' as const, text: result.text }]
        : []
    if (messages.length)
      await appendMessages({
        featureId: args.featureId,
        agentId: args.agent.id,
        activitySession: activity.session(),
        messages,
      }).catch(() => undefined)
  }
}
