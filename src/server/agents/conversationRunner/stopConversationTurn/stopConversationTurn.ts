import { updateAgentConversationRuntime } from '../../../../core/agents/agentConversations/agentConversations'
import type { ConversationRunnerState } from '../conversationRunnerState/conversationRunnerState'

/**
 * Stops a conversation's running turn: kills a harness turn, or interrupts
 * the active Codex turn once it has an id.
 */
export async function stopConversationTurn(
  state: ConversationRunnerState,
  args: { conversationId: string },
): Promise<{ stopped: boolean }> {
  const { dshJobs, codexClients, enqueueSettle } = state
  const props = state.props
  const job = dshJobs.get(args.conversationId)
  if (job?.busy) {
    job.stopped = true
    if (job.antigravity) job.antigravity.stop()
    else job.child.kill()
    await enqueueSettle(() =>
      updateAgentConversationRuntime({
        root: props.root,
        id: args.conversationId,
        patch: { workingSince: null },
      }),
    )
    return { stopped: true }
  }
  const client = codexClients.get(args.conversationId)
  if (!client?.busy) throw new Error('This conversation is not running.')
  if (!client.threadId)
    throw new Error('The conversation is still starting; try again in a moment.')
  const turnStart = client.turnStart
  if (!client.turnId && turnStart) await turnStart
  if (!client.busy || !turnStart || client.turnStart !== turnStart)
    return { stopped: false }
  const turnId = client.turnId
  if (!turnId) throw new Error('Codex did not return the ID of the active turn.')
  client.stopped = true
  try {
    await client.call('turn/interrupt', { threadId: client.threadId, turnId })
  } catch (error) {
    client.stopped = false
    throw error
  }
  await enqueueSettle(() =>
    updateAgentConversationRuntime({
      root: props.root,
      id: args.conversationId,
      patch: { workingSince: null },
    }),
  )
  return { stopped: true }
}
