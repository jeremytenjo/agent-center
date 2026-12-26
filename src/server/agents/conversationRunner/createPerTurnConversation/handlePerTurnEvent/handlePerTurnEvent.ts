import { updateAgentConversationRuntime } from '../../../../../core/agents/agentConversations/agentConversations'
import {
  storedPerTurnSessionId,
  type PerTurnEvent,
} from '../../../claudeStream/claudeStream'
import { isMissingClaudeSessionError } from '../../../claudeStream/missingClaudeSession/missingClaudeSession'
import {
  applyProviderEvents,
  translateProviderEvent,
} from '../../../providerEvents/providerEvents'
import { finalTurnError } from '../../../turnEngine/finalTurnError/finalTurnError'
import type { DshEvent, DshJob } from '../../conversationRunnerTypes'
import type {
  PerTurnArgs,
  PerTurnLaunch,
} from '../preparePerTurnLaunch/preparePerTurnLaunch'
import type { PerTurnResult } from '../settlePerTurnJob/settlePerTurnJob'

/** Store the runtime's session id so the next turn resumes it. */
function recordSession(props: {
  root: string
  event: DshEvent | PerTurnEvent
  job: DshJob
  args: PerTurnArgs
  launch: PerTurnLaunch
  enqueueSettle: <T>(operation: () => Promise<T>) => Promise<T>
}): void {
  const sessionId = props.event.sessionId as string
  props.args.activity.setNativeSession({
    id: sessionId,
    resumed: sessionId === props.launch.sessionId,
  })
  void props
    .enqueueSettle(() =>
      updateAgentConversationRuntime({
        root: props.root,
        id: props.args.conversation.id,
        patch: {
          dshSessionId: storedPerTurnSessionId({ runtime: props.job.runtime, sessionId })
            .sessionId,
        },
      }),
    )
    .catch(() => undefined)
}

/**
 * Apply one runtime event to the running turn: record its activity and
 * progress, store a new session, and settle the turn on its final event.
 */
export function handlePerTurnEvent(props: {
  root: string
  event: DshEvent | PerTurnEvent
  job: DshJob
  args: PerTurnArgs
  launch: PerTurnLaunch
  enqueueSettle: <T>(operation: () => Promise<T>) => Promise<T>
  finish: (result: PerTurnResult) => void
  /** Run the same turn again in a new Claude session. */
  restartInFreshSession: () => void
}): void {
  const { event, job, args, launch } = props
  const normalized = translateProviderEvent({
    provider: launch.runtime,
    input:
      event.type === 'tool_call' && !event.callId
        ? { ...event, callId: `anonymous-${++job.sequence}` }
        : event,
  }).events
  args.activity.observe({ normalized, aggregateFileChanges: true })
  job.activities = applyProviderEvents({
    activities: job.activities,
    events: normalized,
  }).activities
  normalized.forEach((item) => {
    if ((item.kind === 'message' || item.kind === 'reasoning') && item.text.trim())
      job.progress = item.text.slice(-4000)
  })
  if (event.type === 'session' && typeof event.sessionId === 'string') {
    recordSession(props)
    return
  }
  if (event.type === 'status') {
    if (event.phase === 'step_start') job.progress = 'Agent is working…'
    return
  }
  if (event.type !== 'final') return
  const error = finalTurnError({ event, runtimeLabel: launch.runtimeLabel })
  if (
    launch.runtime === 'claude' &&
    launch.sessionId &&
    !args.freshSession &&
    isMissingClaudeSessionError(error)
  ) {
    // The process exits next; the retry, not that exit, settles this turn.
    job.finished = true
    props.restartInFreshSession()
    return
  }
  if (
    launch.sessionId &&
    event.reason?.kind === 'completed' &&
    !args.activity.session().nativeSessionId
  )
    args.activity.setNativeSession({ id: launch.sessionId, resumed: true })
  props.finish({
    conversationId: args.conversation.id,
    text: event.text ?? '',
    terminal: normalized.flatMap((item) =>
      item.kind === 'turn' && item.status !== 'running' ? [item.status] : [],
    )[0],
    ...(error ? { error } : {}),
  })
}
