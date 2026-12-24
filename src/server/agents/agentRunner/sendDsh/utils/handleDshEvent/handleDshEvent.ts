import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import {
  storedPerTurnSessionId,
  type PerTurnEvent,
} from '../../../../claudeStream/claudeStream'
import {
  applyProviderEvents,
  translateProviderEvent,
} from '../../../../providerEvents/providerEvents'
import { finalTurnError } from '../../../../turnEngine/finalTurnError/finalTurnError'
import { type DshJob, type DshEvent } from '../../../agentRunnerTypes'
import type { DshTurn } from '../prepareDshTurn/prepareDshTurn'
import type { DshTurnResult, DshTurnState } from '../finishDshTurn/finishDshTurn'

/**
 * Applies one runtime event to the turn: provider activity, the native
 * session (saved in order), the progress line, and the final result.
 */
export function handleDshEvent(props: {
  context: AgentRunnerContext
  turn: DshTurn
  job: DshJob
  state: DshTurnState
  event: DshEvent | PerTurnEvent
  finish: (result: DshTurnResult) => Promise<void>
}): void {
  const { job, state, event } = props
  const { args, runtime, runtimeLabel, sessionId, activity } = props.turn
  const { saveDshSession } = props.context
  const normalized = translateProviderEvent({
    provider: runtime,
    input:
      event.type === 'tool_call' && !event.callId
        ? { ...event, callId: `anonymous-${++job.sequence}` }
        : event,
  }).events
  activity.observe({ normalized, aggregateFileChanges: true })
  job.providerActivities = applyProviderEvents({
    activities: job.providerActivities,
    events: normalized,
  }).activities
  if (event.type === 'session' && typeof event.sessionId === 'string') {
    activity.setNativeSession({
      id: event.sessionId,
      resumed: event.sessionId === sessionId,
    })
    state.sessionWrite = state.sessionWrite
      .then(() =>
        saveDshSession({
          featureId: args.featureId,
          agentId: args.agent.id,
          ...storedPerTurnSessionId({ runtime, sessionId: event.sessionId! }),
        }),
      )
      .catch(() => undefined)
  } else if (event.type === 'status') {
    if (event.phase === 'step_start' && !job.thinking) job.progress = 'Agent is working…'
  } else if (event.type === 'thinking' && event.text?.trim()) {
    job.thinking = event.text
    job.progress = event.text.slice(-4000)
  } else if (event.type === 'text' && event.text?.trim() && !job.thinking) {
    job.progress = event.text.slice(-4000)
  } else if (event.type === 'tool_call' && !job.thinking) {
    job.progress = `Using ${event.tool ?? 'a tool'}…`
  } else if (event.type === 'final') {
    if (
      sessionId &&
      event.reason?.kind === 'completed' &&
      !activity.session().nativeSessionId
    )
      activity.setNativeSession({ id: sessionId, resumed: true })
    const error = finalTurnError({ event, runtimeLabel })
    void props.finish({
      text: event.text ?? '',
      terminal: normalized.flatMap((item) =>
        item.kind === 'turn' && item.status !== 'running' ? [item.status] : [],
      )[0],
      error,
    })
  }
}
