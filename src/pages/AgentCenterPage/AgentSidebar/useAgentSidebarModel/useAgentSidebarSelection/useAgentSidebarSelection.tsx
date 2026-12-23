import { useCallback, useEffect, useMemo, useRef } from 'react'
import useSWR from 'swr'
import { useAgentTypeFilter } from '../../AgentTypeFilter/AgentTypeFilter'
import { titleBarOwnsNotifications } from '../../../../../utils/navigation/openNotificationEvent/openNotificationEvent'
import { sortFeaturesByStatus } from '../../../../../utils/features/featureSort/featureSort'
import { matchesSearchQuery } from '../../../../../utils/lib/searchText/searchText'
import {
  agentConversationTimestamp,
  featureConversationTimestamp,
  sortSidebarConversations,
  type SidebarConversationEntry,
} from '../../../../../modules/conversations/lib/sidebarConversations/sidebarConversations'
import { readAgentDraft } from '../../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { writeAgentCenterParams } from '../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import type { AgentModelSettingsView } from '../../../../../schemas/agentModel.schema'
import { apiGet, apiPost } from '../../../../../utils/api/api/api'
import {
  type ListedAgent,
  type ListedAgentConversation,
  type ListedFeature,
} from '../../../agentCenterTypes'
import type { useAgentSidebarData } from '../useAgentSidebarData/useAgentSidebarData'

export function useAgentSidebarSelection(
  previous: ReturnType<typeof useAgentSidebarData>,
) {
  const {
    mutateAgents,
    selectedFeature,
    features,
    urlFeatureId,
    setSelectedFeature,
    setSelectedAgentId,
    urlAgentId,
    selectedAgentId,
    props,
    setSearch,
    setSelectedConversationId,
    setActionError,
    setDraftsVersion,
    agentConversations,
    draftsVersion,
    notificationsEnabled,
    setNewAgentMessage,
    search,
    setMessageMatches,
    messageMatches,
    agentConversationGroups,
    showCompleted,
  } = previous
  const lastAgentActivity = useRef<Map<string, string | undefined>>(new Map())
  const notificationsReady = useRef(false)
  const load = useCallback(() => mutateAgents(), [mutateAgents])
  const { data: featureModelSettings } = useSWR<AgentModelSettingsView>(
    selectedFeature ? '/api/agent-models' : null,
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  useEffect(() => {
    if (!features) return
    if (!urlFeatureId) {
      if (selectedFeature) {
        setSelectedFeature(null)
        setSelectedAgentId(null)
      }
      if (urlAgentId) writeAgentCenterParams({ agentId: null }, { replace: true })
      return
    }
    const target = features.find((feature) => feature.id === urlFeatureId)
    if (!target) {
      if (selectedFeature) {
        setSelectedFeature(null)
        setSelectedAgentId(null)
      }
      writeAgentCenterParams({ featureId: null, agentId: null }, { replace: true })
      return
    }
    if (selectedFeature?.id !== target.id) {
      setSelectedFeature(target)
      setSelectedAgentId(null)
    }
    if (urlAgentId) {
      const agent = target.agents.find((candidate) => candidate.id === urlAgentId)
      if (agent) {
        if (selectedAgentId !== urlAgentId) setSelectedAgentId(urlAgentId)
      } else {
        if (selectedAgentId && selectedAgentId !== urlAgentId) setSelectedAgentId(null)
        if (selectedAgentId !== urlAgentId)
          writeAgentCenterParams({ agentId: null }, { replace: true })
      }
    } else if (selectedAgentId) {
      setSelectedAgentId(null)
    }
  }, [features, selectedAgentId, selectedFeature, urlAgentId, urlFeatureId])
  useEffect(() => {
    if (!props.createdFeatureId) return
    let cancelled = false
    void mutateAgents()
      .then((result) => {
        if (cancelled) return
        const feature = result?.features.find(
          (candidate) => candidate.id === props.createdFeatureId,
        )
        if (!feature) return
        setSearch('')
        setSelectedConversationId(null)
        setSelectedFeature(feature)
        setSelectedAgentId(feature.activeAgentId ?? feature.agents[0]?.id ?? null)
      })
      .catch((failure) => {
        if (!cancelled)
          setActionError(failure instanceof Error ? failure.message : String(failure))
      })
    return () => {
      cancelled = true
    }
  }, [props.createdFeatureId, mutateAgents])
  useEffect(() => {
    const onChange = (): void => setDraftsVersion((version) => version + 1)
    window.addEventListener('agent-drafts-changed', onChange)
    window.addEventListener('storage', onChange)
    return () => {
      window.removeEventListener('agent-drafts-changed', onChange)
      window.removeEventListener('storage', onChange)
    }
  }, [])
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
  useEffect(() => {
    if (!features) return
    const present = new Map<string, string | undefined>()
    // On desktop the host announces every project's notifications natively.
    const enabled =
      !titleBarOwnsNotifications() &&
      notificationsEnabled &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    for (const feature of features) {
      for (const agent of feature.agents) {
        const key = `${feature.id}:${agent.id}`
        present.set(key, agent.lastAgentActivityAt)
        if (!notificationsReady.current || !enabled || !agent.lastAgentActivityAt)
          continue
        if (lastAgentActivity.current.get(key) === agent.lastAgentActivityAt) continue
        if (agent.status !== 'finished' && agent.status !== 'failed') continue
        if (
          selectedFeature?.id === feature.id &&
          selectedAgentId === agent.id &&
          document.visibilityState === 'visible'
        )
          continue
        const notification = new Notification(`${agent.name} · ${feature.title}`, {
          body:
            agent.status === 'failed'
              ? (agent.lastError ?? 'Agent failed.')
              : 'Agent finished.',
          tag: key,
        })
        notification.onclick = () => {
          window.focus()
          setSelectedAgentId(agent.id)
          setSelectedFeature(feature)
          writeAgentCenterParams({ featureId: feature.id, agentId: agent.id })
        }
      }
    }
    lastAgentActivity.current = present
    notificationsReady.current = true
  }, [features, notificationsEnabled, selectedFeature?.id, selectedAgentId])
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
  useEffect(() => {
    const trimmed = search.trim()
    if (selectedAgentId || trimmed.length < 2) {
      setMessageMatches(new Map())
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void apiPost<{
        results: { featureId: string; agentId: string; excerpt: string }[]
        conversationResults?: { conversationId: string; excerpt: string }[]
      }>({
        path: '/api/agents/search',
        body: {
          query: trimmed,
          ...(currentFeature ? { featureId: currentFeature.id } : {}),
        },
      })
        .then((result) => {
          if (cancelled) return
          const matches = new Map<string, string>()
          for (const match of result.results)
            matches.set(`${match.featureId}:${match.agentId}`, match.excerpt)
          for (const match of result.conversationResults ?? [])
            matches.set(`conversation:${match.conversationId}`, match.excerpt)
          setMessageMatches(matches)
        })
        .catch(() => {
          if (!cancelled) setMessageMatches(new Map())
        })
    }, 350)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [currentFeature?.id, search, selectedAgentId])
  const query = search.trim().toLowerCase()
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
        .filter((conversation) => Boolean(conversation.archivedAt)),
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
  const isUnstartedFeatureConversation = (agent: ListedAgent): boolean =>
    agent.id === 'agent-1' &&
    (agent.messageCount ?? 0) === 0 &&
    !agent.lastAgentActivityAt
  const featureConversationAgent = currentFeature?.agents.find(
    isUnstartedFeatureConversation,
  )
  const visibleAgents =
    currentFeature?.agents.filter((agent) => !isUnstartedFeatureConversation(agent)) ?? []
  const filteredAgents = useMemo(() => {
    if (!currentFeature) return []
    const statusOrder = {
      failed: 0,
      working: 1,
      finished: 2,
      idle: 3,
    } as const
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
      .sort((left, right) => {
        const pinned = Number(Boolean(right.pinnedAt)) - Number(Boolean(left.pinnedAt))
        if (pinned) return pinned
        const status = statusOrder[left.status] - statusOrder[right.status]
        if (status) return status
        const archived =
          Number(Boolean(left.archivedAt)) - Number(Boolean(right.archivedAt))
        if (archived) return archived
        return (right.lastActivityAt ?? '').localeCompare(left.lastActivityAt ?? '')
      })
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
    ...previous,
    lastAgentActivity,
    notificationsReady,
    load,
    featureModelSettings,
    drafts,
    currentFeature,
    selectedAgent,
    selectedAgentName,
    query,
    filteredFeatures,
    allConversationEntries,
    allSettledConversations,
    listedConversations,
    typeFilter,
    conversationEntries,
    isUnstartedFeatureConversation,
    featureConversationAgent,
    visibleAgents,
    filteredAgents,
    activeAgents,
    completedAgents,
  }
}
