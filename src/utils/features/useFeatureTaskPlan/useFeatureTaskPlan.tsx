import { useMemo } from 'react'

import type { AgentPlanCardItem } from '../../../modules/conversations/ui/AgentPlanCard/AgentPlanCard'
import type { ConversationPlan } from '../../../modules/conversations/ui/ConversationThread/ConversationThread'
import { TaskStatusBadge } from '../../../components/ui/Ui'
import { useApiResource } from '../../api/useApiResource/useApiResource'

type FeatureTasksResponse = {
  tasks: { id: string; title: string; status: string }[]
}

const cardStatus = (status: string): AgentPlanCardItem['status'] =>
  status === 'verified'
    ? 'completed'
    : status === 'in_progress' || status === 'implemented' || status === 'in_review'
      ? 'in_progress'
      : status === 'blocked' || status === 'changes_required'
        ? 'attention'
        : 'pending'

/**
 * A feature run pins the feature's own tasks, with their authoritative status,
 * instead of the agent's informal checklist. It appears once work has started.
 */
export function useFeatureTaskPlan(props: { featureId: string | null }): {
  plan: ConversationPlan | null
} {
  const resource = useApiResource<FeatureTasksResponse>({
    path: props.featureId
      ? `/api/features/${encodeURIComponent(props.featureId)}/tasks`
      : null,
    events: props.featureId
      ? { types: ['features-changed'], featureId: props.featureId }
      : { types: [] },
  })
  const tasks = resource.data?.tasks
  const plan = useMemo((): ConversationPlan | null => {
    if (!tasks?.length) return null
    const started = tasks.some(
      (task) => task.status !== 'todo' && task.status !== 'ready',
    )
    if (!started) return null
    return {
      title: 'Feature tasks',
      items: tasks.map((task) => ({
        id: task.id,
        text: `${task.id} · ${task.title}`,
        status: cardStatus(task.status),
        trailing: <TaskStatusBadge status={task.status} />,
      })),
    }
  }, [tasks])
  return { plan }
}
