import type {
  AgentConversation,
  AgentConversationMessage,
} from '../../../../schemas/agentType.schema'
import type { HandoffRun } from '../../../../schemas/handoff.schema'
import type { HandoffExecutionTurn } from '../../../../schemas/handoffView.schema'

type HandoffMarkerLike = {
  kind?: string
  runId?: string
  deliveryId?: string
}

const markerOf = (message: AgentConversationMessage): HandoffMarkerLike | null =>
  message.handoff && typeof message.handoff === 'object'
    ? (message.handoff as HandoffMarkerLike)
    : null

export type AttributedRunMessages = {
  attribution: 'exact' | 'partial' | 'unavailable'
  attributionNote: string | null
  messages: AgentConversationMessage[]
  turns: HandoffExecutionTurn[]
  changesByPath: Map<string, { path: string; kind?: string; diff?: string }>
}

/**
 * Attributes only the messages in a conversation that belong to one specific
 * handoff run, including its instructions, immediate agent/error response,
 * answered clarifications during that run, and any bounded report_request
 * follow-up for the same runId. Stops immediately at any unrelated manual turn
 * or any different runId so reused conversations never leak activity.
 */
export function attributeRunMessages(props: {
  conversation: AgentConversation | null
  run: HandoffRun
}): AttributedRunMessages {
  const { conversation, run } = props
  if (!conversation) {
    return {
      attribution: 'unavailable',
      attributionNote: 'The implementation conversation is no longer available.',
      messages: [],
      turns: [],
      changesByPath: new Map(),
    }
  }

  const all = conversation.messages
  const startIndex = all.findIndex((message) => {
    if (run.instructionMessageId && message.id === run.instructionMessageId) return true
    const marker = markerOf(message)
    return marker?.kind === 'instructions' && marker.runId === run.id
  })

  if (startIndex < 0) {
    // Check if there is a report_request or reportMessageId directly referencing this run.
    const fallback = all.filter((message) => {
      if (run.reportMessageId && message.id === run.reportMessageId) return true
      const marker = markerOf(message)
      return marker?.runId === run.id
    })
    if (fallback.length === 0) {
      return {
        attribution: 'unavailable',
        attributionNote:
          run.status === 'reserved'
            ? 'Instructions have not been delivered to the implementation conversation yet.'
            : 'The run’s instruction message is no longer present in the retained conversation window.',
        messages: [],
        turns: [],
        changesByPath: new Map(),
      }
    }
    return buildResult({
      messages: fallback,
      attribution: 'partial',
      attributionNote:
        'Only partial message records for this attempt remain in the conversation history.',
    })
  }

  const attributed: AgentConversationMessage[] = [all[startIndex]!]
  let awaitingReply = true

  for (let i = startIndex + 1; i < all.length; i += 1) {
    const message = all[i]!
    const marker = markerOf(message)

    // Any message marked for another run ends this run's slice immediately.
    if (marker?.runId && marker.runId !== run.id) break

    // A report_request follow-up or a Manager's clarification answer for this
    // exact run starts a correlated turn of the same attempt.
    if (
      (marker?.kind === 'report_request' || marker?.kind === 'clarification_response') &&
      marker.runId === run.id
    ) {
      attributed.push(message)
      awaitingReply = true
      continue
    }

    // Any other handoff marker (e.g., notices or another instructions) ends the slice.
    if (marker && marker.runId !== run.id) break

    if (message.role === 'user') {
      // Answered question during an active run belongs to this run.
      if (awaitingReply && message.answers && message.answers.length > 0) {
        attributed.push(message)
        continue
      }
      // Any ordinary manual user message is outside this run!
      break
    }

    // Agent or error response to the current run turn.
    if (awaitingReply) {
      attributed.push(message)
      awaitingReply = false
      continue
    }

    // Once a turn's response has already been captured, any subsequent message
    // without a matching report_request marker for this run does not belong here.
    break
  }

  return buildResult({
    messages: attributed,
    attribution: 'exact',
    attributionNote: null,
  })
}

function buildResult(props: {
  messages: AgentConversationMessage[]
  attribution: 'exact' | 'partial'
  attributionNote: string | null
}): AttributedRunMessages {
  const changesByPath = new Map<string, { path: string; kind?: string; diff?: string }>()
  const turns: HandoffExecutionTurn[] = props.messages.map((message) => {
    const marker = markerOf(message)
    const kind: HandoffExecutionTurn['kind'] =
      marker?.kind === 'instructions'
        ? 'instructions'
        : marker?.kind === 'report_request'
          ? 'report_request'
          : marker?.kind === 'clarification_response'
            ? 'clarification_response'
            : message.role === 'error'
              ? 'error'
              : message.role === 'user' && message.answers?.length
                ? 'answer'
                : 'response'
    message.changes?.forEach((change) => {
      if (change.path) changesByPath.set(change.path, change)
    })
    return {
      id: message.id,
      role: message.role,
      kind,
      text: message.text,
      createdAt: message.createdAt,
      ...(message.answers?.length ? { answers: message.answers } : {}),
      ...(message.attachments?.length ? { attachments: message.attachments } : {}),
      ...(message.changes?.length ? { changesCount: message.changes.length } : {}),
    }
  })

  return {
    attribution: props.attribution,
    attributionNote: props.attributionNote,
    messages: props.messages,
    turns,
    changesByPath,
  }
}
