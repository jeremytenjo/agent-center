import type {
  AgentConversation,
  AgentConversationMessage,
} from '../../../../../schemas/agentType.schema'
import type { HandoffRun } from '../../../../../schemas/handoff.schema'
import type { RuntimeEvidence } from '../../../core/handoffMessages/handoffMessages'

type Marker = { kind?: string; runId?: string; deliveryId?: string }

const markerOf = (message: AgentConversationMessage): Marker =>
  (message.handoff ?? {}) as Marker

/** The message a delivery put in a thread, if it got there. */
export function findDeliveredMessage(props: {
  conversation: AgentConversation
  deliveryId: string
}): { message: AgentConversationMessage | null } {
  return {
    message:
      props.conversation.messages.find(
        (message) => markerOf(message).deliveryId === props.deliveryId,
      ) ?? null,
  }
}

/**
 * How the run's latest turn ended, read from the thread: the newest message
 * Agent Center delivered for the run (instructions, the report request, or a
 * Manager's clarification answer) and the first response after it.
 */
export function readRunTurn(props: { conversation: AgentConversation; runId: string }): {
  anchor: AgentConversationMessage | null
  outcome: 'completed' | 'failed' | 'interrupted'
  response: AgentConversationMessage | null
} {
  const { messages } = props.conversation
  const index = messages.reduce((found, message, position) => {
    const marker = markerOf(message)
    return marker.runId === props.runId &&
      (marker.kind === 'instructions' ||
        marker.kind === 'report_request' ||
        marker.kind === 'clarification_response')
      ? position
      : found
  }, -1)
  if (index < 0) return { anchor: null, outcome: 'interrupted', response: null }
  const response =
    messages
      .slice(index + 1)
      .find((message) => message.role === 'agent' || message.role === 'error') ?? null
  return {
    anchor: messages[index],
    response,
    outcome: !response
      ? 'interrupted'
      : response.role === 'agent'
        ? 'completed'
        : 'failed',
  }
}

export const NO_REPORT_FAILURE = 'The implementation turn ended without a report.'

/**
 * Runtime evidence for a finished run, recorded by Agent Center rather than
 * claimed by the agent: the files the runtime saw change in the run's turns
 * and the runtime error, if any.
 */
export function runEvidence(props: {
  conversation: AgentConversation | null
  run: HandoffRun
  hasReport: boolean
}): { evidence: RuntimeEvidence } {
  const { run } = props
  const messages = props.conversation?.messages ?? []
  const start = messages.findIndex((message) => {
    const marker = markerOf(message)
    return marker.runId === run.id && marker.kind === 'instructions'
  })
  const end = run.completedAt
    ? Date.parse(run.completedAt) + 1_000
    : Number.POSITIVE_INFINITY
  const turn =
    start < 0
      ? []
      : messages.slice(start + 1).filter((m) => Date.parse(m.createdAt) <= end)
  const changedFiles = [
    ...new Set(
      turn.flatMap((message) => (message.changes ?? []).map((change) => change.path)),
    ),
  ]
  const runtimeError =
    turn.filter((message) => message.role === 'error').at(-1)?.text ?? null
  return {
    evidence: {
      turnOutcome:
        run.status === 'completed'
          ? 'completed'
          : run.failure === NO_REPORT_FAILURE
            ? 'no_report'
            : run.status === 'interrupted'
              ? 'interrupted'
              : 'failed',
      runtimeError: runtimeError ? runtimeError.slice(0, 1_000) : null,
      changedFiles,
    },
  }
}
