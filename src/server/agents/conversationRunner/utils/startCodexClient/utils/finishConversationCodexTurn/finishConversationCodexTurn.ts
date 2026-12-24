import { updateAgentConversationRuntime } from '../../../../../../../core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../../../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import {
  appendWorkingTreeChanges,
  dropFileChangeActivities,
  turnFileChanges,
} from '../../../../../gitChanges/gitChanges'
import { partialResponseText } from '../../../../../providerEvents/providerEvents'
import type { CodexClient } from '../../../../conversationRunnerTypes'
import { saveGeneratedImages } from '../../../saveGeneratedImages/saveGeneratedImages'

/**
 * Writes a finished Codex turn into the conversation: the working tree's
 * changes, the reply with generated images, or the partial reply and failure.
 * A stopped turn only clears the working state.
 */
export async function finishConversationCodexTurn(props: {
  root: string
  conversationId: string
  client: CodexClient
  activity: CodexClient['activity']
  stopped: boolean
  status: string | undefined
  failure: string
  generatedImages: string[]
}): Promise<void> {
  const { client, activity, stopped, status, failure, generatedImages } = props
  const args = props
  if (stopped) {
    activity?.finish({ status: 'interrupted' })
    await updateAgentConversationRuntime({
      root: args.root,
      id: args.conversationId,
      patch: { workingSince: null },
    }).catch(() => undefined)
    return
  }
  if (!stopped) {
    await appendWorkingTreeChanges({
      root: client.runtimeRoot,
      activities: client.activities,
      baseline: client.baseline,
      ...(client.startRevision ? { revision: client.startRevision } : {}),
    }).catch(() => undefined)
  }
  // The final message keeps the turn's changes so its card survives later turns.
  const changes = turnFileChanges(client.activities)
  activity?.finish({
    status: status === 'completed' || status === 'interrupted' ? status : 'failed',
    observedTurn: status === 'completed',
    changes:
      status === 'completed' && !client.progress.trim() ? changes.length : undefined,
  })
  if (status === 'completed') {
    const text = client.progress.trim()
    const { attachments } = await saveGeneratedImages({
      root: args.root,
      conversationId: args.conversationId,
      paths: generatedImages,
    }).catch(() => ({ attachments: [] }))
    if (text || attachments.length) {
      await appendAgentConversationMessages({
        root: args.root,
        id: args.conversationId,
        activitySession: activity?.session(),
        messages: [
          {
            role: 'agent',
            text,
            changes,
            ...(attachments.length ? { attachments } : {}),
          },
        ],
      })
        .then(() => dropFileChangeActivities(client.activities))
        .catch(() => undefined)
    } else {
      await updateAgentConversationRuntime({
        root: args.root,
        id: args.conversationId,
        patch: { workingSince: null },
      }).catch(() => undefined)
    }
    return
  }
  const partialText = partialResponseText({
    activities: client.activities,
    text: client.progress,
    error: failure,
  }).text
  const { attachments } = await saveGeneratedImages({
    root: args.root,
    conversationId: args.conversationId,
    paths: generatedImages,
  }).catch(() => ({ attachments: [] }))
  await appendAgentConversationMessages({
    root: args.root,
    id: args.conversationId,
    activitySession: activity?.session(),
    messages: [
      ...(partialText || attachments.length
        ? [
            {
              role: 'agent' as const,
              text: partialText,
              ...(attachments.length ? { attachments } : {}),
            },
          ]
        : []),
      { role: 'error', text: failure, changes },
    ],
  })
    .then(() => dropFileChangeActivities(client.activities))
    .catch(() => undefined)
}
