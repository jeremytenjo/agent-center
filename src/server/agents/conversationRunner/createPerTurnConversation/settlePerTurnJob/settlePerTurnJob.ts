import { rm } from 'node:fs/promises'

import { updateAgentConversationRuntime } from '../../../../../core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import {
  claudeSignInRequiredMessage,
  providerSetupMessage,
} from '../../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import { isClaudeSignInFailure } from '../../../claudeStream/claudeStream'
import {
  appendWorkingTreeChanges,
  dropFileChangeActivities,
  turnFileChanges,
} from '../../../gitChanges/gitChanges'
import { failedTurnMessages } from '../../../providerEvents/providerEvents'
import type { DshJob } from '../../conversationRunnerTypes'

/** How a per-turn runtime ended its turn. */
export type PerTurnResult = {
  conversationId: string
  text?: string
  error?: string
  terminal?: 'completed' | 'interrupted' | 'failed'
}

const clearWorking = (props: { root: string; conversationId: string }) =>
  updateAgentConversationRuntime({
    root: props.root,
    id: props.conversationId,
    patch: { workingSince: null },
  }).catch(() => undefined)

/** Record a failed turn's partial reply and error; a Claude sign-in failure asks to connect instead. */
async function appendFailedTurn(props: {
  root: string
  job: DshJob
  result: PerTurnResult & { error: string }
  changes: ReturnType<typeof turnFileChanges>
}): Promise<string | undefined> {
  const { job, result } = props
  const signInRequired = job.runtime === 'claude' && isClaudeSignInFailure(result.error)
  const setupSignIn = signInRequired && job.setupConversation
  await appendAgentConversationMessages({
    root: props.root,
    id: result.conversationId,
    activitySession: job.activity.session(),
    messages: failedTurnMessages({
      activities: job.activities,
      text: result.text,
      error: result.error,
      omitPartial: setupSignIn,
      errorMessage: setupSignIn
        ? {
            role: 'agent' as const,
            text: providerSetupMessage.text,
            ctas: providerSetupMessage.ctas,
          }
        : {
            role: 'error' as const,
            text: signInRequired ? claudeSignInRequiredMessage : result.error,
            changes: props.changes,
          },
    }).messages,
  })
    .then(() => dropFileChangeActivities(job.activities))
    .catch(() => undefined)
  return signInRequired ? undefined : result.error
}

/**
 * Settle a finished turn: record its working-tree changes, free its process
 * and files, finish its activity, and write the final message. Returns the
 * failure the turn recorded, which another model might not have.
 */
export async function settlePerTurnJob(props: {
  root: string
  job: DshJob
  result: PerTurnResult
}): Promise<string | undefined> {
  const { job, result } = props
  try {
    if (!job.stopped)
      await appendWorkingTreeChanges({
        root: job.runtimeRoot,
        activities: job.activities,
        baseline: job.baseline,
        ...(job.startRevision ? { revision: job.startRevision } : {}),
      }).catch(() => undefined)
    job.end()
    await Promise.all(
      job.turnDirectories.map((directory) =>
        rm(directory, { recursive: true, force: true }).catch(() => undefined),
      ),
    )
    const terminal =
      job.stopped || result.terminal === 'interrupted'
        ? 'interrupted'
        : result.error
          ? 'failed'
          : 'completed'
    const changes = turnFileChanges(job.activities)
    job.activity.finish({
      status: terminal,
      observedTurn: result.terminal === 'completed',
      changes:
        !job.stopped && !result.error && !result.text?.trim()
          ? changes.length
          : undefined,
    })
    if (job.stopped) {
      await clearWorking({ root: props.root, conversationId: result.conversationId })
      return undefined
    }
    // The final message keeps the turn's changes so its card survives later turns.
    if (result.error)
      return await appendFailedTurn({
        root: props.root,
        job,
        result: { ...result, error: result.error },
        changes,
      })
    const text = result.text?.trim()
    if (!text) {
      await clearWorking({ root: props.root, conversationId: result.conversationId })
      return undefined
    }
    await appendAgentConversationMessages({
      root: props.root,
      id: result.conversationId,
      activitySession: job.activity.session(),
      messages: [{ role: 'agent', text, changes }],
    })
      .then(() => dropFileChangeActivities(job.activities))
      .catch(() => undefined)
    return undefined
  } finally {
    // Keep the turn busy until every write settles so an observer never sees
    // idle while the final message is still being persisted.
    job.busy = false
  }
}
