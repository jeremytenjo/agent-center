/**
 * Sidebar conversation list ordering.
 *
 * Feature conversations and custom agent conversations share one flat list
 * (D-07). The list is ordered by last activity, newest first, with a pinned
 * feature kept above the recency order because pinning is an explicit override.
 * Types stay comparable by exposing the newest timestamp for each kind.
 */

export type SidebarConversationEntry<TFeature, TAgent> =
  | {
      kind: 'feature'
      key: string
      timestamp: string
      pinned: boolean
      feature: TFeature
    }
  | {
      kind: 'agent'
      key: string
      timestamp: string
      pinned: boolean
      conversation: TAgent
    }

const newestTimestamp = (values: Array<string | undefined>): string | undefined => {
  let newest: string | undefined
  for (const value of values) {
    if (!value) continue
    if (!newest || value > newest) newest = value
  }
  return newest
}

/**
 * A feature's last activity is the newest of its own state update and its
 * agents' activity, so sending a message in a feature agent conversation moves
 * the feature back to the top.
 */
export const featureConversationTimestamp = (feature: {
  updatedAt: string
  agents: Array<{ lastActivityAt?: string }>
}): string =>
  newestTimestamp([
    feature.updatedAt,
    ...feature.agents.map((agent) => agent.lastActivityAt),
  ]) ?? feature.updatedAt

export const agentConversationTimestamp = (conversation: {
  lastActivityAt?: string
  updatedAt?: string
  createdAt: string
}): string =>
  newestTimestamp([
    conversation.lastActivityAt,
    conversation.updatedAt,
    conversation.createdAt,
  ]) ?? conversation.createdAt

/**
 * Orders a mixed list: pinned conversations first, then newest activity. Ties
 * fall back to the stable key so re-renders do not reshuffle equal timestamps.
 */
export function sortSidebarConversations<TFeature, TAgent>(
  entries: Array<SidebarConversationEntry<TFeature, TAgent>>,
): Array<SidebarConversationEntry<TFeature, TAgent>> {
  return [...entries].sort((left, right) => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
    const byTime = right.timestamp.localeCompare(left.timestamp)
    if (byTime !== 0) return byTime
    return left.key.localeCompare(right.key)
  })
}
