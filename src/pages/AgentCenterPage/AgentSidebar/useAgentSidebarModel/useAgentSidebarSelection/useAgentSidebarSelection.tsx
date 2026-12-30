import { useCallback, useEffect, useMemo } from 'react'
import useSWR from 'swr'
import { useAgentTypeFilter } from '../../AgentTypeFilter/AgentTypeFilter'
import { sortFeaturesByStatus } from '../../../../../utils/features/featureSort/featureSort'
import { matchesSearchQuery } from '../../../../../utils/lib/searchText/searchText'
import {
  agentConversationTimestamp,
  featureConversationTimestamp,
  sortSidebarConversations,
  type SidebarConversationEntry,
} from '../../../../../modules/conversations/lib/sidebarConversations/sidebarConversations'
import { readAgentDraft } from '../../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import type { AgentModelSettingsView } from '../../../../../schemas/agentModel.schema'
import { apiGet } from '../../../../../utils/api/api/api'
import {
  type ListedAgent,
  type ListedAgentConversation,
  type ListedFeature,
} from '../../../agentCenterTypes'
import type { useAgentSidebarData } from '../useAgentSidebarData/useAgentSidebarData'
import {
  useAgentFinishNotifications,
  useMessageSearch,
  useUrlSelectionSync,
  type SidebarData,
} from './useSidebarSelectionEffects/useSidebarSelectionEffects'

const statusOrder = {
  failed: 0,
  working: 1,
  finished: 2,
  idle: 3,
} as const

/** Pinned first, then by status, active before archived, newest activity first. */
function compareAgents(left: ListedAgent, right: ListedAgent): number {
  const pinned = Number(Boolean(right.pinnedAt)) - Number(Boolean(left.pinnedAt))
  if (pinned) return pinned
  const status = statusOrder[left.status] - statusOrder[right.status]
  if (status) return status
  const archived = Number(Boolean(left.archivedAt)) - Number(Boolean(right.archivedAt))
  if (archived) return archived
  return (right.lastActivityAt ?? '').localeCompare(left.lastActivityAt ?? '')
}

function isUnstartedFeatureConversation(agent: ListedAgent): boolean {
  return (
    agent.id === 'agent-1' &&
    (agent.messageCount ?? 0) === 0 &&
    !agent.lastAgentActivityAt
  )
}

/** The feature and agent conversations the sidebar lists, filtered by search and agent type. */
function useSidebarConversationList({
  previous,
  query,
}: {
  previous: SidebarData
  query: string
}) {
  const { features, props, search, messageMatches, agentConversationGroups } = previous
  const { agentConversations } = previous
  const filteredFeatures = useMemo(() => {
    const sorted = sortFeaturesByStatus(
      props.workspace
        ? (features ?? []).filter((feature) => feature.id === props.workspace?.featureId)
        : (features ?? []),
    )
    if (!query) return sorted
    return sorted.filter(
      (feature) =>
        feature.agents.some((agent) => messageMatches.has(`${feature.id}:${agent.id}`)) ||
        matchesSearchQuery(
          [feature.title, feature.description, feature.id, ...feature.tags].join(' '),
          search,
        ),
    )
  }, [
    features,
    query,
    search,
    messageMatches,
    props.workspace?.featureId,
    Boolean(props.workspace),
  ])
  const allConversationEntries = useMemo<
    Array<SidebarConversationEntry<ListedFeature, ListedAgentConversation>>
  >(
    () =>
      sortSidebarConversations([
        ...filteredFeatures.map((feature) => ({
          kind: 'feature' as const,
          key: `feature:${feature.id}`,
          timestamp: featureConversationTimestamp(feature),
          pinned: Boolean(feature.pinnedAt),
          feature,
        })),
        ...agentConversationGroups.flatMap((group) =>
          group.conversations
            .filter((conversation) => !conversation.archivedAt)
            .map((conversation) => ({
              kind: 'agent' as const,
              key: `agent:${conversation.id}`,
              timestamp: agentConversationTimestamp(conversation),
              pinned: Boolean(conversation.pinnedAt),
              conversation,
            })),
        ),
      ]),
    [agentConversationGroups, filteredFeatures],
  )
  // Settled conversations follow the same search filter as the active list.
  const allSettledConversations = useMemo(
    () =>
      agentConversationGroups
        .flatMap((group) => group.conversations)
        .filter((conversation) => Boolean(conversation.archivedAt))
        .sort(
          (left, right) =>
            agentConversationTimestamp(right).localeCompare(
              agentConversationTimestamp(left),
            ) || left.id.localeCompare(right.id),
        ),
    [agentConversationGroups],
  )
  const listedConversations = useMemo(
    () => (agentConversations?.groups ?? []).flatMap((group) => group.conversations),
    [agentConversations],
  )
  const typeFilter = useAgentTypeFilter({
    features,
    conversations: listedConversations,
    entries: allConversationEntries,
    settled: allSettledConversations,
  })
  const conversationEntries = typeFilter.entries
  return {
    filteredFeatures,
    allConversationEntries,
    allSettledConversations,
    listedConversations,
    typeFilter,
    conversationEntries,
  }
}

/** The open feature's agents that match the search, in sidebar order. */
function useFeatureAgents(props: {
  currentFeature: ListedFeature | null
  drafts: Map<string, string>
  query: string
  search: string
  messageMatches: Map<string, string>
  showCompleted: boolean
}) {
  const { currentFeature, drafts, query, search, messageMatches, showCompleted } = props
  const featureConversationAgent = currentFeature?.agents.find(
    isUnstartedFeatureConversation,
  )
  const visibleAgents =
    currentFeature?.agents.filter((agent) => !isUnstartedFeatureConversation(agent)) ?? []
  const filteredAgents = useMemo(() => {
    if (!currentFeature) return []
    return visibleAgents
      .filter(
        (agent) =>
          !query ||
          matchesSearchQuery(
            [
              agent.name,
              agent.goal ?? '',
              drafts.get(`${currentFeature.id}:${agent.id}`) ?? '',
            ].join(' '),
            search,
          ) ||
          messageMatches.has(`${currentFeature.id}:${agent.id}`),
      )
      .sort(compareAgents)
  }, [
    currentFeature,
    drafts,
    messageMatches,
    query,
    search,
    showCompleted,
    visibleAgents,
  ])
  const activeAgents = filteredAgents.filter((agent) => !agent.archivedAt)
  const completedAgents = filteredAgents.filter((agent) => agent.archivedAt)
  return {
    isUnstartedFeatureConversation,
    featureConversationAgent,
    visibleAgents,
    filteredAgents,
    activeAgents,
    completedAgents,
  }
}

export function useAgentSidebarSelection(
  previous: ReturnType<typeof useAgentSidebarData>,
) {
  const {
    mutateAgents,
    selectedFeature,
    features,
    selectedAgentId,
    agentConversations,
    draftsVersion,
    setNewAgentMessage,
    search,
    messageMatches,
    showCompleted,
  } = previous
  const load = useCallback(() => mutateAgents(), [mutateAgents])
  const { data: featureModelSettings } = useSWR<AgentModelSettingsView>(
    selectedFeature ? '/api/agent-models' : null,
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  useUrlSelectionSync({ previous })
  const drafts = useMemo(() => {
    const map = new Map<string, string>()
    for (const feature of features ?? []) {
      for (const agent of feature.agents) {
        const text = readAgentDraft(feature.id, agent.id).trim()
        if (text) map.set(`${feature.id}:${agent.id}`, text)
      }
    }
    for (const group of agentConversations?.groups ?? []) {
      for (const conversation of group.conversations) {
        const text = readAgentDraft('conversation', conversation.id).trim()
        if (text) map.set(`conversation:${conversation.id}`, text)
      }
    }
    return map
  }, [features, agentConversations, draftsVersion])
  const { lastAgentActivity, notificationsReady } = useAgentFinishNotifications({
    previous,
  })
  const currentFeature = useMemo(
    () =>
      selectedFeature
        ? (features?.find((feature) => feature.id === selectedFeature.id) ??
          selectedFeature)
        : null,
    [features, selectedFeature],
  )
  useEffect(() => {
    setNewAgentMessage(currentFeature ? readAgentDraft(currentFeature.id, 'new') : '')
  }, [currentFeature?.id])
  const selectedAgent = selectedAgentId
    ? currentFeature?.agents.find((agent) => agent.id === selectedAgentId)
    : undefined
  const selectedAgentName = selectedAgentId ? (selectedAgent?.name ?? 'Agent') : null
  useMessageSearch({ previous, currentFeatureId: currentFeature?.id })
  const query = search.trim().toLowerCase()
  return {
    ...previous,
    ...useSidebarConversationList({ previous, query }),
    ...useFeatureAgents({
      currentFeature,
      drafts,
      query,
      search,
      messageMatches,
      showCompleted,
    }),
    lastAgentActivity,
    notificationsReady,
    load,
    featureModelSettings,
    drafts,
    currentFeature,
    selectedAgent,
    selectedAgentName,
    query,
  }
}
