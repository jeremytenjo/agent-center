export type PendingSettleMap = ReadonlyMap<string, string | null>

/**
 * Overlays in-flight settle (`string` timestamp) and un-settle (`null`)
 * decisions onto server data so rows move immediately and revert cleanly if
 * the request fails or another revalidation lands mid-flight.
 */
export function applyOptimisticArchivedAt<
  TItem extends { id: string; archivedAt?: string },
>(props: {
  items: TItem[]
  pending: PendingSettleMap
  keyOf: (item: TItem) => string
}): { items: TItem[] } {
  if (props.pending.size === 0) return { items: props.items }
  return {
    items: props.items.map((item) => {
      const key = props.keyOf(item)
      if (!props.pending.has(key)) return item
      const override = props.pending.get(key)
      if (override === null) {
        if (!item.archivedAt) return item
        const { archivedAt: _removed, ...rest } = item
        return rest as TItem
      }
      return { ...item, archivedAt: override }
    }),
  }
}

export function withPendingSettle(props: {
  pending: PendingSettleMap
  key: string
  archivedAt: string | null
}): { pending: Map<string, string | null> } {
  const next = new Map(props.pending)
  next.set(props.key, props.archivedAt)
  return { pending: next }
}

export function withoutPendingSettle(props: { pending: PendingSettleMap; key: string }): {
  pending: Map<string, string | null>
} {
  if (!props.pending.has(props.key)) return { pending: new Map(props.pending) }
  const next = new Map(props.pending)
  next.delete(props.key)
  return { pending: next }
}

export function applyOptimisticFeatureAgents<
  TAgent extends { id: string; archivedAt?: string },
  TFeature extends { id: string; agents: TAgent[] },
>(props: {
  features: TFeature[] | undefined
  pending: PendingSettleMap
}): {
  features: TFeature[] | null
} {
  if (!props.features) return { features: null }
  if (props.pending.size === 0) return { features: props.features }
  return {
    features: props.features.map((feature) => ({
      ...feature,
      agents: applyOptimisticArchivedAt({
        items: feature.agents,
        pending: props.pending,
        keyOf: (agent) => `agent:${feature.id}:${agent.id}`,
      }).items,
    })),
  }
}

export function applyOptimisticConversationGroups<
  TConversation extends { id: string; archivedAt?: string },
  TGroup extends { conversations: TConversation[] },
  TData extends { groups: TGroup[] },
>(props: {
  data: TData | null | undefined
  pending: PendingSettleMap
}): {
  data: TData | null
} {
  if (!props.data) return { data: null }
  if (props.pending.size === 0) return { data: props.data }
  return {
    data: {
      ...props.data,
      groups: props.data.groups.map((group) => ({
        ...group,
        conversations: applyOptimisticArchivedAt({
          items: group.conversations,
          pending: props.pending,
          keyOf: (conversation) => `conversation:${conversation.id}`,
        }).items,
      })),
    },
  }
}
