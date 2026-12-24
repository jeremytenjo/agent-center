import { startHandoffRun } from '../../../../../core/handoffRuns/handoffRuns'
import { recordHandoffDeliveryOutcome } from '../../../../../core/handoffDeliveries/handoffDeliveries'
import { readConversation } from '../../../utils/coordinatorHelpers'

/**
 * Records that the run started with the conversation's workspace, provider
 * session and model, and marks its instructions delivered.
 */
export async function recordRunStart(props: {
  root: string
  runId: string
  conversationId: string
  deliveryId: string
  baseCommitSha?: string | null
  state: { model?: string; runtime?: string | null }
  messageId: string
}) {
  const { root, conversationId, baseCommitSha, state, messageId } = props
  const conversation = await readConversation({ root, conversationId })
  await startHandoffRun({
    root,
    runId: props.runId,
    references: {
      ...(conversation?.workspaceId ? { workspaceId: conversation.workspaceId } : {}),
      ...(conversation?.workspaceBranch
        ? { workspaceBranch: conversation.workspaceBranch }
        : {}),
      ...(conversation?.threadId || conversation?.dshSessionId
        ? { providerSessionId: conversation.threadId ?? conversation.dshSessionId }
        : {}),
      ...(baseCommitSha ? { baseCommitSha } : {}),
      instructionMessageId: messageId,
      ...(conversation?.modelId || state.model
        ? { modelId: state.model ?? conversation?.modelId }
        : {}),
      ...(state.runtime ? { runtimeKind: state.runtime } : {}),
    },
  })
  await recordHandoffDeliveryOutcome({
    root,
    deliveryId: props.deliveryId,
    outcome: { status: 'delivered', messageId },
  })
}
