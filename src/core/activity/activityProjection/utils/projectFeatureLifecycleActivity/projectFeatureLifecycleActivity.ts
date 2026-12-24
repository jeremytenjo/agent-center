import {
  activityEventSchema,
  type ActivityEventInput,
  type ActivityIdentity,
  type DevelopmentSession,
} from '../../../../../schemas/activity.schema'
import { FEATURE_AGENT_TYPE_ID } from '../../../../../schemas/agentType.schema'
import type { FeatureState } from '../../../../../schemas/state.schema'
import { activityKey } from '../../../projectActivity/projectActivity'

/** Run sessions, task status changes and archive changes added since the previous state. */
export function projectFeatureLifecycleActivity(props: {
  state: FeatureState
  previous?: FeatureState
}): { events: ActivityEventInput[]; sessions: DevelopmentSession[] } {
  const featureId = props.state.featureId
  const base = {
    version: 1 as const,
    featureId,
    source: 'feature-state',
    client: 'agent-center',
  }
  const events: ActivityEventInput[] = []
  const sessions: DevelopmentSession[] = []
  const previousRuns = new Map(props.previous?.agentRuns?.map((run) => [run.id, run]))
  props.state.agentRuns?.forEach((run) => {
    const previous = previousRuns.get(run.id)
    if (previous && previous.status === run.status && previous.threadId === run.threadId)
      return
    if (!activityEventSchema.shape.occurredAt.safeParse(run.startedAt).success) return
    const identity: ActivityIdentity = {
      featureId,
      taskId: run.taskId,
      runId: run.id,
      planVersion: run.planVersion,
      agentId: run.agentId,
      conversationId: run.agentId,
      agentTypeId: FEATURE_AGENT_TYPE_ID,
      nativeSessionId: run.threadId,
      workspaceId: props.state.featureAgents?.find((agent) => agent.id === run.agentId)
        ?.worktreeBranch,
      client: 'agent-center',
    }
    const sessionId = activityKey({ parts: [featureId, run.id, 'run'] })
    sessions.push({ ...identity, id: sessionId, startedAt: run.startedAt })
    if (
      run.finishedAt &&
      (run.status === 'completed' ||
        run.status === 'interrupted' ||
        run.status === 'failed')
    ) {
      events.push({
        ...base,
        ...identity,
        sessionId,
        sourceId: activityKey({ parts: [featureId, run.id, run.status, run.finishedAt] }),
        type: `session_${run.status}`,
        occurredAt: run.finishedAt,
        reference: { kind: 'agent_run', id: run.id },
      })
    }
  })
  Object.entries(props.state.tasks).forEach(([taskId, task]) => {
    const previousLength = props.previous?.tasks[taskId]?.history.length ?? 0
    task.history.slice(previousLength).forEach((change, index) => {
      const id = activityKey({
        parts: [
          featureId,
          taskId,
          previousLength + index,
          change.at,
          change.from,
          change.to,
        ],
      })
      events.push({
        ...base,
        taskId,
        sourceId: id,
        type: 'task_lifecycle_changed',
        occurredAt: change.at,
        reference: { kind: 'task_history', id: String(previousLength + index) },
        metadata: { previousStatus: change.from, status: change.to },
      })
    })
  })
  const archiveLength = props.previous?.archive?.events.length ?? 0
  props.state.archive?.events.slice(archiveLength).forEach((change, index) => {
    events.push({
      ...base,
      sourceId: activityKey({
        parts: [featureId, archiveLength + index, change.at, change.action],
      }),
      type: 'feature_lifecycle_changed',
      occurredAt: change.at,
      reference: { kind: 'feature_history', id: String(archiveLength + index) },
      metadata: { status: change.action },
    })
  })
  return { events, sessions }
}
