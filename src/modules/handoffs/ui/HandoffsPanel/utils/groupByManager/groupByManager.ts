import type {
  HandoffConversationRef,
  HandoffOverview,
  InitiativeOverviewItem,
} from '../../../../../../schemas/handoffView.schema'

export type ManagerGroup = {
  managerConversationId: string
  manager: HandoffConversationRef | null
  initiatives: InitiativeOverviewItem[]
  /** Handoffs in the group that are active or queued. */
  activeCount: number
  attentionCount: number
}

/**
 * Groups the loaded pages by originating Manager conversation, a view of who
 * started the work, not an ownership hierarchy. Groups needing attention come
 * first, then groups in the order their newest initiative arrived, so rows do
 * not reshuffle on every event.
 */
export function groupByManager(props: { pages: HandoffOverview[] }): {
  groups: ManagerGroup[]
  conversations: Record<string, HandoffConversationRef>
} {
  const conversations = Object.assign(
    {},
    ...props.pages.map((page) => page.conversations),
  ) as Record<string, HandoffConversationRef>
  const byManager = new Map<string, ManagerGroup>()
  props.pages
    .flatMap((page) => page.initiatives)
    .forEach((item) => {
      const id = item.initiative.managerConversationId
      const group = byManager.get(id) ?? {
        managerConversationId: id,
        manager: conversations[id] ?? null,
        initiatives: [],
        activeCount: 0,
        attentionCount: 0,
      }
      if (
        group.initiatives.some(
          (existing) => existing.initiative.id === item.initiative.id,
        )
      )
        return
      group.initiatives.push(item)
      group.activeCount += item.handoffs.filter((entry) =>
        ['implementing', 'clarification_required', 'queued'].includes(
          entry.handoff.status,
        ),
      ).length
      // Each independent action counts, as the server's summary counts them.
      group.attentionCount +=
        (item.attention ? 1 : 0) +
        item.handoffs.reduce(
          (total, entry) =>
            total + (entry.attentions?.length || (entry.attention ? 1 : 0)),
          0,
        )
      byManager.set(id, group)
    })
  const groups = [...byManager.values()]
    .map((group, index) => ({ group, index }))
    .sort(
      (left, right) =>
        Number(right.group.attentionCount > 0) - Number(left.group.attentionCount > 0) ||
        left.index - right.index,
    )
    .map(({ group }) => group)
  return { groups, conversations }
}
