import type { MergeReview } from '../mergeReviewStore/mergeReviewStore'
import { setNotificationsArchived } from '../../notifications/notifications'
import type { loadFeatureBundle } from '../../../features/loadFeatureBundle/loadFeatureBundle'
import {
  createFeatureAgent,
  setActiveFeatureAgent,
} from '../../featureAgents/featureAgents'
import { appendFeatureAgentMessages } from '../../featureAgents/featureAgentActivity/featureAgentActivity'
import { readFeatureAgents } from '../../featureAgents/featureAgentStore/featureAgentStore'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'

export const archiveReviewNotifications = async (props: {
  root: string
  reviews: MergeReview[]
}): Promise<void> => {
  await Promise.all(
    props.reviews.map((review) =>
      setNotificationsArchived({
        root: props.root,
        scope: { kind: 'feature', featureId: review.featureId },
        ids: [review.notificationId],
        archived: true,
      }),
    ),
  )
}

export const ensureReviewAgent = async (props: {
  root: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
  marker: string
  summary: string
}): Promise<string> => {
  const existingAgents = readFeatureAgents({ state: props.bundle.state })
  const existing = existingAgents.agents.find(
    (agent) => !agent.archivedAt && agent.goal?.includes(props.marker),
  )
  if (existing) return existing.id
  const name = `Merge review · ${props.bundle.feature.title}`.slice(0, 80)
  const goal = `${props.marker} Review the verified revisions of ${props.bundle.feature.title} and report the merge outcome.`
  const created = await createFeatureAgent({
    root: props.root,
    featureId: props.bundle.feature.id,
    input: { name, goal },
  })
  const agent =
    created.agents.find((candidate) => candidate.goal?.includes(props.marker)) ??
    created.agents.at(-1)
  if (!agent)
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: 'The merge review agent could not be created.',
    })
  // Creating a review agent must not steal the conversation the user was in.
  if (existingAgents.activeAgentId && existingAgents.activeAgentId !== agent.id) {
    await setActiveFeatureAgent({
      root: props.root,
      featureId: props.bundle.feature.id,
      agentId: existingAgents.activeAgentId,
    }).catch(() => undefined)
  }
  await appendFeatureAgentMessages({
    root: props.root,
    featureId: props.bundle.feature.id,
    agentId: agent.id,
    messages: [{ role: 'agent', text: props.summary }],
  }).catch(() => undefined)
  return agent.id
}
