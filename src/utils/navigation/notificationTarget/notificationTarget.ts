/**
 * Resolve a notification to the feature agent it belongs to. A feature without
 * a matching agent stays at the feature level instead of guessing.
 */
export function resolveNotificationTarget(props: {
  notification: { featureId: string; agentId?: string }
  features: { id: string; agents: { id: string }[] }[]
}): { featureId: string; agentId: string | null } | undefined {
  const feature = props.features.find(
    (candidate) => candidate.id === props.notification.featureId,
  )
  if (!feature) return undefined
  const agent = props.notification.agentId
    ? feature.agents.find((candidate) => candidate.id === props.notification.agentId)
    : undefined
  return { featureId: feature.id, agentId: agent?.id ?? null }
}
