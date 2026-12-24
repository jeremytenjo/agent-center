import { useEffect, useRef } from 'react'
import { titleBarOwnsNotifications } from '../../../../../../utils/navigation/openNotificationEvent/openNotificationEvent'
import { writeAgentCenterParams } from '../../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiPost } from '../../../../../../utils/api/api/api'
import type { useAgentSidebarData } from '../../useAgentSidebarData/useAgentSidebarData'

export type SidebarData = ReturnType<typeof useAgentSidebarData>

/** Follows the URL's feature and agent, a newly created feature, and draft changes. */
export function useUrlSelectionSync({ previous }: { previous: SidebarData }) {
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
  } = previous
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
}

/** Announces agents that finished or failed while their conversation was not in view. */
export function useAgentFinishNotifications({ previous }: { previous: SidebarData }) {
  const {
    selectedFeature,
    features,
    setSelectedFeature,
    setSelectedAgentId,
    selectedAgentId,
    notificationsEnabled,
  } = previous
  const lastAgentActivity = useRef<Map<string, string | undefined>>(new Map())
  const notificationsReady = useRef(false)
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
  return { lastAgentActivity, notificationsReady }
}

/** Searches conversation messages once the query has two characters. */
export function useMessageSearch({
  previous,
  currentFeatureId,
}: {
  previous: SidebarData
  currentFeatureId: string | undefined
}) {
  const { selectedAgentId, search, setMessageMatches } = previous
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
          ...(currentFeatureId ? { featureId: currentFeatureId } : {}),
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
  }, [currentFeatureId, search, selectedAgentId])
}
