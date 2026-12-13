import { useAgentSidebarWidth } from '../useAgentSidebarWidth/useAgentSidebarWidth'
import { AgentCenterPage } from '../AgentCenterPage'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../../lib/apiEvents/subscribeApiEvents/subscribeApiEvents'
import { capitalizeName } from '../../../lib/formatName'
import { ConversationRow } from '../../../components/ConversationRow/ConversationRow'
import { useDraftAttachments } from '../../../hooks/useDraftAttachments/useDraftAttachments'
import {
  attachmentLimitError,
  attachmentsFit,
} from '../../../lib/chatAttachments/chatAttachments'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  noAiProviderLabel,
  useConnectedModelLabel,
} from '../../../hooks/useConnectedModelLabel/useConnectedModelLabel'
import useSWR from 'swr'
import {
  ArrowLeftIcon,
  CheckIcon,
  LoaderIcon,
  ChevronRightIcon,
  GitBranchIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  WrenchIcon,
} from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { PinStateIcon } from '../../../components/ui/PinStateIcon'
import { Input } from '../../../components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu'
import { ErrorState, formatStatusLabel } from '../../../components/ui/Ui'
import { AgentComposer } from '../../../components/AgentComposer/AgentComposer'
import { AgentConversationPane } from '../../../components/AgentConversationPane/AgentConversationPane'
import { AgentTypePicker } from '../../../components/AgentTypePicker/AgentTypePicker'
import { NewAgentComposer } from '../../../components/NewAgentComposer/NewAgentComposer'
import { SETUP_ASSISTANT_AGENT_TYPE_ID } from '../../../schemas/agentType.schema'
import { useProjectSetup } from '../../../hooks/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../../hooks/useSetupProvider/useSetupProvider'
import { startProjectSetupChat } from '../../../lib/projectSetup/projectSetup'
import {
  NotificationPopover,
  type NotificationItem,
} from '../../../components/NotificationPopover/NotificationPopover'
import {
  OPEN_NOTIFICATION_EVENT,
  takePendingNotification,
  titleBarOwnsNotifications,
} from '../../../lib/openNotificationEvent'
import { sortFeaturesByStatus } from '../../../lib/featureSort'
import { matchesSearchQuery } from '../../../lib/searchText'
import { resolveNotificationTarget } from '../../../lib/notificationTarget/notificationTarget'
import {
  agentConversationTimestamp,
  featureConversationTimestamp,
  sortSidebarConversations,
  type SidebarConversationEntry,
} from '../../../lib/sidebarConversations'
import {
  agentDraftKey,
  clearAgentDraft,
  readAgentDraft,
  writeAgentDraft,
} from '../../../lib/agentDrafts'
import { requestComposerFocus } from '../../../lib/composerFocus/composerFocus'
import { agentCenterSettingsLink } from '../../../lib/agentFeatureUrl'
import {
  readAgentChatParam,
  readAgentConversationParam,
  readStoredAgentConversation,
  writeStoredAgentConversation,
  readAgentFeatureParam,
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '../../../lib/agentFeatureUrl'
import { cn } from '../../../lib/utils'
import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'
import { apiDelete, apiGet, apiPost } from '../../../utils/api'
import {
  type FeatureAgentsResponse,
  type ListedAgent,
  type ListedAgentConversation,
  type ListedAgentConversations,
  type ListedFeature,
} from '../agentCenterTypes'
import {
  featureStatusDot,
  filterAgentConversationGroups,
  formatAgentDuration,
  formatAgentRelative,
} from '../utils/agentCenterFormat'
import { FeatureListSkeleton } from '../AgentCenterSkeletons/AgentCenterSkeletons'
import { type SettleTarget, SettleToast, settleKey } from '../SettleToast/SettleToast'

export function AgentConversationErrors(props: {
  data: ListedAgentConversations | null
}) {
  const error = props.data?.typesError ?? null
  const conversationErrors = props.data?.conversationErrors ?? []
  if (!error && conversationErrors.length === 0) return null
  return (
    <p role='alert' className='px-1 text-xs text-destructive'>
      {[error, ...conversationErrors.map((failure) => failure.message)]
        .filter(Boolean)
        .join(' ')}
    </p>
  )
}

export function AgentSidebar(props: {
  docked?: boolean
  /** Which edge of the shell the rail sits on. The default is the web sidebar. */
  side?: 'left' | 'right'
  /** Select this conversation once when it appears and nothing else is open. */
  autoOpenConversationId?: string | null
  /** The project shell shows setup status inside the setup conversation. */
  hideSetupBanner?: boolean
  onCreateFeature?: () => void
  createdFeatureId?: string | null
  workspace?: {
    projectName: string
    name: string
    id: string
    branch: string | null
    featureId: string | null
    onProjects: () => void
    onProject: () => void
  }
}) {
  const settingsLink = agentCenterSettingsLink()
  const { connectedModel } = useConnectedModelLabel()
  const {
    data: agentsData,
    error: agentsRequestError,
    mutate: mutateAgents,
  } = useSWR<{
    features: ListedFeature[]
    agentConversations?: ListedAgentConversations
  }>(
    '/api/agents/sidebar',
    (path) =>
      apiGet<{
        features: ListedFeature[]
        agentConversations?: ListedAgentConversations
      }>({
        path,
      }),
    { refreshInterval: 60_000, revalidateOnFocus: true },
  )
  useEffect(() => {
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (
          event.type === 'features-changed' ||
          event.type === 'agent-conversations-changed' ||
          event.type === API_EVENTS_RECONNECTED
        )
          void mutateAgents()
      },
    })
    return () => subscription.unsubscribe()
  }, [mutateAgents])
  const features = agentsData?.features ?? null
  const agentConversations = useMemo(() => {
    const data = agentsData?.agentConversations
    if (!data || !props.workspace) return data ?? null
    return {
      ...data,
      groups: data.groups.map((group) => ({
        ...group,
        conversations: group.conversations.filter((conversation) => {
          if (!conversation.workspaceId)
            return (
              props.workspace?.id === 'main' ||
              conversation.typeId === SETUP_ASSISTANT_AGENT_TYPE_ID ||
              (conversation.typeId === 'task' && conversation.title === 'Project setup')
            )
          return (
            conversation.workspaceId === props.workspace?.id &&
            (conversation.workspaceBranch ?? null) === props.workspace?.branch
          )
        }),
      })),
    }
  }, [agentsData?.agentConversations, props.workspace?.id, props.workspace?.branch])
  const error = agentsRequestError
    ? agentsRequestError instanceof Error
      ? agentsRequestError.message
      : String(agentsRequestError)
    : null
  const { sidebarWidth, startSidebarResize, resizeSidebarWithKeyboard } =
    useAgentSidebarWidth({ side: props.side })
  const [selectedFeature, setSelectedFeature] = useState<ListedFeature | null>(null)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const appliedWorkspace = useRef<string | null>(null)
  const [search, setSearch] = useState('')
  const [messageMatches, setMessageMatches] = useState<Map<string, string>>(new Map())
  const agentConversationQuery = search.trim()
  const agentConversationGroups = useMemo(
    () =>
      filterAgentConversationGroups(
        agentConversations,
        agentConversationQuery,
        messageMatches,
      ),
    [agentConversations, agentConversationQuery, messageMatches],
  )
  const [showCompleted, setShowCompleted] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [draftsVersion, setDraftsVersion] = useState(0)
  const [creatingAgent, setCreatingAgent] = useState(false)
  const [liveStartedAt, setLiveStartedAt] = useState<string | null>(null)
  const [notificationsEnabled] = useState(() => {
    if (typeof window === 'undefined') return false
    try {
      return window.localStorage.getItem('ac-agent-notifications') === '1'
    } catch {
      return false
    }
  })
  const [newAgentMessage, setNewAgentMessage] = useState('')
  const {
    attachments: featureAttachments,
    setAttachments: setFeatureAttachments,
    ready: featureAttachmentsReady,
    error: featureDraftError,
  } = useDraftAttachments({
    draftKey: selectedFeature ? agentDraftKey(selectedFeature.id, 'new') : null,
  })
  const [featureModelId, setFeatureModelId] = useState<string | undefined>(undefined)
  const [featureEffort, setFeatureEffort] = useState<string | undefined>(undefined)
  const [pendingFeatureMessage, setPendingFeatureMessage] = useState<{
    id: string
    text: string
    files: File[]
  } | null>(null)
  const [urlFeatureId, setUrlFeatureId] = useState<string | null>(() =>
    readAgentFeatureParam(),
  )
  const [urlAgentId, setUrlAgentId] = useState<string | null>(() => readAgentChatParam())
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(
    () => readAgentConversationParam() ?? readStoredAgentConversation(),
  )
  useEffect(() => {
    const workspaceKey = `${props.workspace?.id}:${props.workspace?.branch ?? ''}`
    if (!props.workspace || !features || appliedWorkspace.current === workspaceKey) return
    const feature = props.workspace.featureId
      ? features.find((item) => item.id === props.workspace?.featureId)
      : null
    if (props.workspace.featureId && !feature) {
      setSelectedFeature(null)
      setSelectedAgentId(null)
      setSelectedConversationId(null)
      return
    }
    const firstApply = appliedWorkspace.current === null
    appliedWorkspace.current = workspaceKey
    // The workspace the page opened in has no feature to select: keep what the
    // user opened (or the URL restored) while the feature list was loading.
    // Switching workspaces still starts from that workspace's own state.
    if (firstApply && !feature) return
    setSelectedFeature(feature ?? null)
    setSelectedAgentId(null)
    setSelectedConversationId(null)
    setUrlFeatureId(feature?.id ?? null)
    setUrlAgentId(null)
    writeStoredAgentConversation({ conversationId: null })
    writeAgentConversationParam({ conversationId: null }, { replace: true })
    writeAgentCenterParams(
      { featureId: feature?.id ?? null, agentId: null },
      { replace: true },
    )
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }, [props.workspace?.id, props.workspace?.branch, props.workspace?.featureId, features])
  const [typePickerOpen, setTypePickerOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<ListedAgent | null>(null)
  const [deletingAgent, setDeletingAgent] = useState(false)
  const [pendingDeleteConversation, setPendingDeleteConversation] = useState<{
    id: string
    title?: string
  } | null>(null)
  const [deletingConversation, setDeletingConversation] = useState(false)
  const [renamingConversation, setRenamingConversation] = useState(false)
  const [conversationName, setConversationName] = useState('')
  const [savingConversationName, setSavingConversationName] = useState(false)
  const [conversationNameError, setConversationNameError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [settleToast, setSettleToast] = useState<{
    target: SettleTarget
    /** The header button also closed the item; undo opens it again. */
    reopen: boolean
  } | null>(null)
  // Items whose settle or un-settle request is in flight. The ref guards
  // against a second click before the state update renders.
  const settlingKeys = useRef(new Set<string>())
  const [settling, setSettling] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    if (!settleToast) return
    const timer = window.setTimeout(() => setSettleToast(null), 8000)
    return () => window.clearTimeout(timer)
  }, [settleToast])
  const [searchingMessages, setSearchingMessages] = useState(false)
  const lastAgentActivity = useRef<Map<string, string | undefined>>(new Map())
  const notificationsReady = useRef(false)
  const load = useCallback(() => {
    void mutateAgents()
  }, [mutateAgents])
  const { data: featureModelSettings } = useSWR<AgentModelSettingsView>(
    selectedFeature ? '/api/agent-models' : null,
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
    { revalidateOnFocus: true, shouldRetryOnError: false },
  )
  useEffect(() => {
    const sync = (): void => {
      setUrlFeatureId(readAgentFeatureParam())
      setUrlAgentId(readAgentChatParam())
      setSelectedConversationId(
        readAgentConversationParam() ?? readStoredAgentConversation(),
      )
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    writeStoredAgentConversation({ conversationId: selectedConversationId })
  }, [selectedConversationId])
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
      setSearchingMessages(false)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      setSearchingMessages(true)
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
        .finally(() => {
          if (!cancelled) setSearchingMessages(false)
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
  const conversationEntries = useMemo<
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
  const settledConversations = useMemo(
    () =>
      agentConversationGroups
        .flatMap((group) => group.conversations)
        .filter((conversation) => Boolean(conversation.archivedAt)),
    [agentConversationGroups],
  )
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
      .filter((agent) => true)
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

  const openFeature = (feature: ListedFeature): void => {
    setSearch('')
    setShowCompleted(false)
    setSelectedAgentId(null)
    setSelectedFeature(feature)
    setSelectedConversationId(null)
    setNewAgentMessage(readAgentDraft(feature.id, 'new'))
    writeAgentCenterParams({ featureId: feature.id, agentId: null })
    writeAgentConversationParam({ conversationId: null })
  }
  const pinFeature = async (feature: ListedFeature, pinned: boolean): Promise<void> => {
    setActionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(feature.id)}/pin`,
        body: { pinned },
      })
      await load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const openAgent = (feature: ListedFeature, agent: ListedAgent): void => {
    setActionError(null)
    setSearch('')
    requestComposerFocus()
    setSelectedAgentId(agent.id)
    setSelectedFeature(feature)
    setSelectedConversationId(null)
    writeAgentCenterParams({ featureId: feature.id, agentId: agent.id })
    writeAgentConversationParam({ conversationId: null })
    void apiPost({
      path: `/api/features/${encodeURIComponent(feature.id)}/chat-agents/${encodeURIComponent(agent.id)}/active`,
      body: {},
    }).catch((failure) =>
      setActionError(failure instanceof Error ? failure.message : String(failure)),
    )
    void apiPost({
      path: `/api/features/${encodeURIComponent(feature.id)}/chat-agents/${encodeURIComponent(agent.id)}/inbox`,
      body: { action: 'read' },
    })
      .then(() => load())
      .catch(() => undefined)
  }
  const setup = useProjectSetup()
  const setupProvider = useSetupProvider()
  const [startingSetup, setStartingSetup] = useState(false)
  const startSetup = async (): Promise<void> => {
    if (startingSetup) return
    setStartingSetup(true)
    setActionError(null)
    try {
      const result = await startProjectSetupChat({
        issues: setup.issues,
        needsProvider: !setupProvider.ready,
      })
      openConversation(result.conversationId)
      void load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setStartingSetup(false)
    }
  }
  const openConversation = (conversationId: string): void => {
    writeStoredAgentConversation({ conversationId })
    setActionError(null)
    setSearch('')
    requestComposerFocus()
    setSelectedFeature(null)
    setSelectedAgentId(null)
    setUrlFeatureId(null)
    setUrlAgentId(null)
    setSelectedConversationId(conversationId)
    writeAgentCenterParams({ featureId: null, agentId: null })
    writeAgentConversationParam({ conversationId })
  }
  const closeConversation = (): void => {
    setSelectedConversationId(null)
    writeStoredAgentConversation({ conversationId: null })
    writeAgentConversationParam({ conversationId: null })
  }
  const autoOpenedConversation = useRef(false)
  useEffect(() => {
    if (autoOpenedConversation.current || !props.autoOpenConversationId) return
    if (selectedConversationId || selectedFeature || selectedAgentId) return
    const exists = (agentConversations?.groups ?? []).some((group) =>
      group.conversations.some(
        (conversation) => conversation.id === props.autoOpenConversationId,
      ),
    )
    if (!exists) return
    autoOpenedConversation.current = true
    openConversation(props.autoOpenConversationId)
  }, [
    agentConversations,
    props.autoOpenConversationId,
    selectedAgentId,
    selectedConversationId,
    selectedFeature,
  ])
  const startedConversation = (started: { conversationId: string }): void => {
    openConversation(started.conversationId)
    void load()
  }
  const inboxAction = async (
    feature: ListedFeature,
    agent: Pick<ListedAgent, 'id'>,
    action: 'read' | 'unread' | 'pin' | 'unpin' | 'archive' | 'unarchive',
  ): Promise<{ ok: boolean }> => {
    setActionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(feature.id)}/chat-agents/${encodeURIComponent(agent.id)}/inbox`,
        body: { action },
      })
      await load()
      return { ok: true }
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
      return { ok: false }
    }
  }
  const conversationInbox = async (
    conversationId: string,
    action: 'read' | 'unread' | 'pin' | 'unpin' | 'archive' | 'unarchive',
  ): Promise<{ ok: boolean }> => {
    setActionError(null)
    try {
      await apiPost({
        path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/inbox`,
        body: { action },
      })
      await load()
      return { ok: true }
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
      return { ok: false }
    }
  }
  const renameConversation = async (
    conversationId: string,
    title: string,
  ): Promise<void> => {
    await apiPost({
      path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/title`,
      body: { title },
    })
    await load()
  }
  /**
   * Settle or un-settle a conversation or agent. Every settle button goes
   * through here: the button shows a spinner while the request runs, and
   * settling offers an undo toast.
   */
  const toggleSettled = async (props: {
    target: SettleTarget
    settled: boolean
    /** Runs after a successful settle, such as closing the open item. */
    onSettled?: () => void
  }): Promise<{ ok: boolean }> => {
    const key = settleKey({ target: props.target })
    if (settlingKeys.current.has(key)) return { ok: false }
    settlingKeys.current.add(key)
    setSettling(new Set(settlingKeys.current))
    try {
      const action = props.settled ? 'unarchive' : 'archive'
      const { ok } =
        props.target.kind === 'conversation'
          ? await conversationInbox(props.target.conversationId, action)
          : await inboxAction(props.target.feature, { id: props.target.agentId }, action)
      if (!ok) return { ok }
      if (props.settled) {
        setSettleToast((toast) =>
          toast && settleKey({ target: toast.target }) === key ? null : toast,
        )
        return { ok }
      }
      setSettleToast({ target: props.target, reopen: Boolean(props.onSettled) })
      props.onSettled?.()
      return { ok }
    } finally {
      settlingKeys.current.delete(key)
      setSettling(new Set(settlingKeys.current))
    }
  }
  const selectedAgentSettling = Boolean(
    currentFeature &&
    selectedAgent &&
    settling.has(`agent:${currentFeature.id}:${selectedAgent.id}`),
  )
  const completeSelectedAgent = async (): Promise<void> => {
    if (!currentFeature || !selectedAgent) return
    const settled = Boolean(selectedAgent.archivedAt)
    const close = () => {
      setSelectedAgentId(null)
      setSearch('')
      writeAgentCenterParams({ agentId: null })
    }
    const { ok } = await toggleSettled({
      target: {
        kind: 'agent',
        feature: currentFeature,
        agentId: selectedAgent.id,
        title: selectedAgent.name,
      },
      settled,
      onSettled: close,
    })
    if (ok && settled) close()
  }
  const createAgent = async (): Promise<void> => {
    if (!currentFeature || creatingAgent) return
    setCreatingAgent(true)
    setActionError(null)
    try {
      const result = await apiPost<FeatureAgentsResponse>({
        path: `/api/features/${encodeURIComponent(currentFeature.id)}/chat-agents`,
        body: { name: 'New agent' },
      })
      setSearch('')
      setSelectedAgentId(result.activeAgentId)
      requestComposerFocus()
      writeAgentCenterParams({
        featureId: currentFeature.id,
        agentId: result.activeAgentId,
      })
      void load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreatingAgent(false)
    }
  }
  const addFeatureAttachments = (files: File[]): void => {
    if (files.length === 0) return
    const next = [...featureAttachments, ...files]
    if (!attachmentsFit({ files: next })) {
      setActionError(attachmentLimitError)
      return
    }
    setActionError(null)
    setFeatureAttachments(next)
  }
  const updateNewAgentMessage = (value: string): void => {
    setNewAgentMessage(value)
    if (currentFeature) writeAgentDraft(currentFeature.id, 'new', value)
  }
  const startFeatureChat = async (): Promise<void> => {
    if (!currentFeature || creatingAgent) return
    const text = newAgentMessage.trim()
    if (!text && featureAttachments.length === 0) return
    setCreatingAgent(true)
    setActionError(null)
    try {
      const agentPath = (id: string, action: string): string =>
        `/api/features/${encodeURIComponent(currentFeature.id)}/chat-agents/${encodeURIComponent(id)}/${action}`
      let agentId =
        featureConversationAgent?.id ??
        [...currentFeature.agents].reverse().find((agent) => !agent.archivedAt)?.id
      const existing = agentId
        ? currentFeature.agents.find((candidate) => candidate.id === agentId)
        : undefined
      if (agentId && existing) {
        // The two settings updates are independent; send them together instead of
        // stacking two round trips before the message can be delivered.
        const updates: Promise<unknown>[] = []
        if (featureModelId && featureModelId !== existing.modelId)
          updates.push(
            apiPost({
              path: agentPath(agentId, 'model'),
              body: { modelId: featureModelId },
            }),
          )
        if (featureEffort && featureEffort !== existing.reasoningEffort)
          updates.push(
            apiPost({
              path: agentPath(agentId, 'effort'),
              body: { effort: featureEffort },
            }),
          )
        if (updates.length > 0) await Promise.all(updates)
      }
      if (!agentId) {
        const result = await apiPost<FeatureAgentsResponse>({
          path: `/api/features/${encodeURIComponent(currentFeature.id)}/chat-agents`,
          body: {
            name: 'New agent',
            ...(featureModelId ? { modelId: featureModelId } : {}),
            ...(featureEffort ? { effort: featureEffort } : {}),
          },
        })
        agentId = result.activeAgentId || result.agents.at(-1)?.id
      }
      if (!agentId) throw new Error('Could not start the conversation.')
      const files = featureAttachments
      clearAgentDraft(currentFeature.id, 'new')
      setNewAgentMessage('')
      setFeatureAttachments([])
      setPendingFeatureMessage({
        id: `feature-message-${Date.now()}`,
        text,
        files,
      })
      setSelectedAgentId(agentId)
      requestComposerFocus()
      writeAgentCenterParams({ featureId: currentFeature.id, agentId })
      void load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreatingAgent(false)
    }
  }
  const deleteCompletedAgent = async (): Promise<void> => {
    if (!pendingDelete || !currentFeature) return
    setDeletingAgent(true)
    setDeleteError(null)
    try {
      await apiDelete({
        path: `/api/features/${encodeURIComponent(currentFeature.id)}/chat-agents/${encodeURIComponent(pendingDelete.id)}`,
        body: {},
      })
      setPendingDelete(null)
      await load()
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setDeletingAgent(false)
    }
  }
  const deleteConversation = async (): Promise<void> => {
    if (!pendingDeleteConversation || deletingConversation) return
    setDeletingConversation(true)
    setDeleteError(null)
    try {
      await apiDelete({
        path: `/api/agent-conversations/${encodeURIComponent(pendingDeleteConversation.id)}`,
        body: {},
      })
      if (selectedConversationId === pendingDeleteConversation.id) closeConversation()
      setPendingDeleteConversation(null)
      await load()
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setDeletingConversation(false)
    }
  }
  const saveConversationName = async (): Promise<void> => {
    if (!selectedConversationId || savingConversationName) return
    const name = conversationName.trim()
    if (!name) {
      setConversationNameError('Enter a conversation name.')
      return
    }
    setSavingConversationName(true)
    setConversationNameError(null)
    try {
      await renameConversation(selectedConversationId, name)
      setRenamingConversation(false)
    } catch (failure) {
      setConversationNameError(
        failure instanceof Error ? failure.message : String(failure),
      )
    } finally {
      setSavingConversationName(false)
    }
  }
  const settleSelectedConversation = async (): Promise<void> => {
    if (!selectedConversationId) return
    await toggleSettled({
      target: {
        kind: 'conversation',
        conversationId: selectedConversationId,
        title: selectedConversation?.title ?? 'Untitled conversation',
      },
      settled: Boolean(selectedConversation?.archivedAt),
      onSettled: closeConversation,
    })
  }
  const undoSettle = async (): Promise<void> => {
    if (!settleToast) return
    const { target, reopen } = settleToast
    setSettleToast(null)
    const { ok } = await toggleSettled({ target, settled: true })
    if (!ok || !reopen || selectedConversationId || selectedFeature || selectedAgentId)
      return
    if (target.kind === 'conversation') openConversation(target.conversationId)
    else if (currentFeature?.id === target.feature.id) {
      setSelectedAgentId(target.agentId)
      writeAgentCenterParams({ featureId: target.feature.id, agentId: target.agentId })
    }
  }
  const openNotification = useCallback(
    (notification: NotificationItem): void => {
      void (async () => {
        const fresh = await mutateAgents().catch(() => undefined)
        const pool = fresh?.features ?? features ?? []
        const target = resolveNotificationTarget({
          notification,
          features: pool,
        })
        if (!target) return
        const feature = pool.find((candidate) => candidate.id === target.featureId)
        if (!feature) return
        setSelectedFeature(feature)
        setSelectedAgentId(target.agentId)
        setSelectedConversationId(null)
        setSearch('')
        requestComposerFocus()
        writeAgentCenterParams({
          featureId: feature.id,
          agentId: target.agentId,
        })
      })()
    },
    [features, mutateAgents],
  )
  const openNotificationRef = useRef(openNotification)
  openNotificationRef.current = openNotification
  // The desktop title bar owns the bell; it may open this rail to show a
  // notification, so take the request on mount and on each later event.
  useEffect(() => {
    const take = (): void => {
      const notification = takePendingNotification()
      if (notification) openNotificationRef.current(notification)
    }
    take()
    window.addEventListener(OPEN_NOTIFICATION_EVENT, take)
    return () => window.removeEventListener(OPEN_NOTIFICATION_EVENT, take)
  }, [])
  const showNotificationBell = !titleBarOwnsNotifications()

  const statusLabel = {
    working: 'Working',
    failed: 'Failed',
    finished: 'Finished',
    idle: 'Ready',
  } as const

  const renderAgentRow = (agent: (typeof visibleAgents)[number]) => {
    if (!currentFeature) return null
    const key = `${currentFeature.id}:${agent.id}`
    return (
      <ConversationRow
        key={agent.id}
        title={agent.name}
        openLabel={`${agent.name}, ${statusLabel[agent.status]}${agent.unread ? ', unread' : ''}`}
        status={agent.status}
        detail={
          agent.goal ? (agent.goal !== agent.name ? agent.goal : null) : 'No goal set'
        }
        meta={
          <>
            <span>
              {statusLabel[agent.status]}
              {agent.status === 'working' && agent.workingSince
                ? ` · ${formatAgentDuration(agent.workingSince)}`
                : ''}
            </span>
            {agent.worktreeBranch ? (
              <>
                <span aria-hidden='true'>·</span>
                <span
                  className='flex min-w-0 items-center gap-1'
                  title={agent.worktreeBranch}
                >
                  <GitBranchIcon aria-hidden='true' className='size-3 shrink-0' />
                  <span className='truncate'>{agent.worktreeBranch}</span>
                </span>
              </>
            ) : null}
            <span aria-hidden='true'>·</span>
            <span>{formatAgentRelative(agent.lastActivityAt)}</span>
            {agent.archivedAt ? (
              <>
                <span aria-hidden='true'>·</span>
                <span>Settled</span>
              </>
            ) : null}
          </>
        }
        error={agent.lastError && agent.status === 'failed' ? agent.lastError : null}
        messageMatch={messageMatches.get(key)}
        draft={drafts.get(key)}
        pinned={Boolean(agent.pinnedAt)}
        unread={Boolean(agent.unread)}
        settled={Boolean(agent.archivedAt)}
        settling={settling.has(`agent:${currentFeature.id}:${agent.id}`)}
        onOpen={() => openAgent(currentFeature, agent)}
        onTogglePin={() =>
          void inboxAction(currentFeature, agent, agent.pinnedAt ? 'unpin' : 'pin')
        }
        onToggleSettled={() =>
          void toggleSettled({
            target: {
              kind: 'agent',
              feature: currentFeature,
              agentId: agent.id,
              title: agent.name,
            },
            settled: Boolean(agent.archivedAt),
          })
        }
        onDiscardDraft={() => {
          clearAgentDraft(currentFeature.id, agent.id)
          setDraftsVersion((version) => version + 1)
        }}
        onDelete={
          agent.archivedAt
            ? () => {
                setDeleteError(null)
                setPendingDelete(agent)
              }
            : undefined
        }
      />
    )
  }

  const renderConversationRow = (conversation: ListedAgentConversation) => {
    const key = `conversation:${conversation.id}`
    const status = conversation.workingSince
      ? 'working'
      : conversation.lastError
        ? 'failed'
        : 'idle'
    return (
      <ConversationRow
        key={conversation.id}
        title={conversation.title ?? 'Untitled conversation'}
        status={status}
        detail={(() => {
          const running = connectedModel(conversation.modelId, conversation.effort)
          return running
            ? capitalizeName(conversation.typeName)
            : `${capitalizeName(conversation.typeName)} · ${noAiProviderLabel}`
        })()}
        meta={
          <>
            <span>
              {conversation.workingSince
                ? 'Working'
                : conversation.lastError
                  ? 'Failed'
                  : 'Ready'}
            </span>
            <span aria-hidden='true'>·</span>
            <span>{formatAgentRelative(agentConversationTimestamp(conversation))}</span>
            {conversation.archivedAt ? (
              <>
                <span aria-hidden='true'>·</span>
                <span>Settled</span>
              </>
            ) : null}
          </>
        }
        error={conversation.workingSince ? null : conversation.lastError}
        messageMatch={messageMatches.get(key)}
        draft={drafts.get(key)}
        pinned={Boolean(conversation.pinnedAt)}
        unread={Boolean(conversation.unread)}
        settled={Boolean(conversation.archivedAt)}
        settling={settling.has(`conversation:${conversation.id}`)}
        onOpen={() => {
          openConversation(conversation.id)
          if (conversation.unread) void conversationInbox(conversation.id, 'read')
        }}
        onTogglePin={() =>
          void conversationInbox(conversation.id, conversation.pinnedAt ? 'unpin' : 'pin')
        }
        onToggleSettled={() =>
          void toggleSettled({
            target: {
              kind: 'conversation',
              conversationId: conversation.id,
              title: conversation.title ?? 'Untitled conversation',
            },
            settled: Boolean(conversation.archivedAt),
          })
        }
        onDiscardDraft={() => {
          clearAgentDraft('conversation', conversation.id)
          setDraftsVersion((version) => version + 1)
        }}
        onDelete={
          conversation.archivedAt
            ? () => {
                setDeleteError(null)
                setPendingDeleteConversation({
                  id: conversation.id,
                  title: conversation.title,
                })
              }
            : undefined
        }
      />
    )
  }

  const renderFeatureRow = (feature: ListedFeature) => (
    <li key={feature.id}>
      <div
        className={cn(
          'group flex items-stretch rounded-xl border border-border/70 bg-card/40 transition-colors hover:border-border hover:bg-muted/50',
          feature.pinnedAt && 'bg-muted/20',
        )}
      >
        <button
          type='button'
          className='flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
          onClick={() => openFeature(feature)}
        >
          <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
            <span className='flex min-w-0 items-center gap-1.5'>
              <span
                className='truncate text-sm font-medium text-foreground'
                title={feature.description}
              >
                {feature.title}
              </span>
              {feature.pinnedAt ? (
                <PinStateIcon
                  pinned
                  label='Pinned'
                  className='size-3 shrink-0 text-muted-foreground'
                />
              ) : null}
            </span>
            <span className='flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground'>
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  featureStatusDot(feature.status),
                )}
                aria-hidden='true'
              />
              <span>{formatStatusLabel(feature.status)}</span>
              <span aria-hidden='true'>·</span>
              <span>
                {feature.taskProgress.total > 0
                  ? `${feature.taskProgress.verified}/${feature.taskProgress.total} verified`
                  : 'No tasks'}
              </span>
              <span aria-hidden='true'>·</span>
              <span>
                {feature.agentCount} {feature.agentCount === 1 ? 'agent' : 'agents'}
              </span>
              {feature.blockerCount > 0 ? (
                <>
                  <span aria-hidden='true'>·</span>
                  <span className='text-destructive'>{feature.blockerCount} blocked</span>
                </>
              ) : null}
              <span aria-hidden='true'>·</span>
              <span>{formatAgentRelative(featureConversationTimestamp(feature))}</span>
            </span>
          </span>
          <ChevronRightIcon
            aria-hidden='true'
            className='size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-muted-foreground'
          />
        </button>
        <div className='flex shrink-0 items-center px-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'>
          <button
            type='button'
            aria-label={feature.pinnedAt ? 'Unpin feature' : 'Pin feature'}
            title={feature.pinnedAt ? 'Unpin feature' : 'Pin feature'}
            aria-pressed={Boolean(feature.pinnedAt)}
            className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
            onClick={() => void pinFeature(feature, !feature.pinnedAt)}
          >
            <PinStateIcon pinned={Boolean(feature.pinnedAt)} className='size-3' />
          </button>
        </div>
      </div>
    </li>
  )

  const activeFeatureId = (currentFeature ?? selectedFeature)?.id ?? null
  // With nothing to list, the rail shows the new-agent composer instead.
  const railIsEmpty =
    !error &&
    features?.length === 0 &&
    !agentConversations?.groups.some((group) => group.conversations.length > 0)
  const selectedConversation = selectedConversationId
    ? ((agentConversations?.groups ?? [])
        .flatMap((group) => group.conversations)
        .find((conversation) => conversation.id === selectedConversationId) ?? null)
    : null

  return (
    <aside
      id='agent-sidebar'
      aria-label='Agent conversations'
      className={
        props.docked
          ? 'relative flex h-full min-h-0 shrink-0 flex-col gap-4 overflow-hidden border-r border-border bg-background p-4'
          : props.side === 'right'
            ? 'relative flex h-full min-h-0 shrink-0 flex-col gap-4 overflow-hidden border-l border-border bg-background p-4'
            : 'sticky top-0 z-10 flex h-screen shrink-0 flex-col gap-4 overflow-hidden border-r border-border bg-background p-4'
      }
      style={{ width: props.docked ? '100%' : sidebarWidth }}
    >
      <div className='relative flex min-w-0 items-start justify-between gap-2'>
        {selectedAgentId ? (
          <Button
            variant='ghost'
            size='sm'
            className='-ml-2 h-auto min-w-0 max-w-full flex-1 shrink items-start justify-start gap-1.5 px-2 py-1 text-left'
            onClick={() => {
              setSelectedAgentId(null)
              setUrlAgentId(null)
              setSearch('')
              writeAgentCenterParams({ agentId: null })
            }}
            title='Back to feature agents'
          >
            <ArrowLeftIcon aria-hidden='true' className='mt-1 size-4 shrink-0' />
            <span className='sr-only'>Back to feature agents: </span>
            <span className='flex min-w-0 flex-col items-start gap-0.5'>
              <span className='max-w-full truncate text-[10.5px] font-normal leading-tight text-muted-foreground'>
                {selectedFeature?.title ?? 'Feature'}
              </span>
              <span className='max-w-full truncate leading-tight'>
                {selectedAgentName}
              </span>
            </span>
          </Button>
        ) : selectedFeature ? (
          <Button
            variant='ghost'
            size='sm'
            className='-ml-2 h-auto min-w-0 max-w-full flex-1 shrink items-start justify-start gap-1.5 px-2 py-1 text-left'
            onClick={() => {
              setSelectedFeature(null)
              setSelectedAgentId(null)
              setUrlFeatureId(null)
              setUrlAgentId(null)
              setSearch('')
              writeAgentCenterParams({ featureId: null, agentId: null })
            }}
            title={selectedFeature.title}
          >
            <ArrowLeftIcon aria-hidden='true' className='mt-0.5 size-4 shrink-0' />
            <span className='sr-only'>Back to features: </span>
            <span className='flex min-w-0 flex-col items-start gap-0.5'>
              <span className='max-w-full truncate'>{selectedFeature.title}</span>
              <span className='flex items-center gap-1.5 text-xs font-normal text-muted-foreground'>
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    featureStatusDot((currentFeature ?? selectedFeature).status),
                  )}
                  aria-hidden='true'
                />
                {formatStatusLabel((currentFeature ?? selectedFeature).status)}
              </span>
            </span>
          </Button>
        ) : selectedConversationId ? (
          <Button
            variant='ghost'
            size='sm'
            className='-ml-2 h-auto min-w-0 max-w-full flex-1 shrink items-start justify-start gap-1.5 px-2 py-1 text-left'
            onClick={closeConversation}
            title={selectedConversation?.title ?? 'Untitled conversation'}
          >
            <ArrowLeftIcon aria-hidden='true' className='mt-0.5 size-4 shrink-0' />
            <span className='sr-only'>Back to agent conversations: </span>
            <span className='flex min-w-0 flex-col items-start gap-0.5'>
              <span className='max-w-full truncate'>
                {selectedConversation?.title ?? 'Untitled conversation'}
              </span>
              <span className='max-w-full truncate text-xs font-normal text-muted-foreground'>
                {selectedConversation
                  ? capitalizeName(selectedConversation.typeName)
                  : 'Agent conversation'}
              </span>
            </span>
          </Button>
        ) : props.workspace ? (
          <div className='min-w-0'>
            <div className='flex items-center gap-1'>
              <h2 className='truncate font-medium'>Agents</h2>
            </div>
          </div>
        ) : (
          <div className='flex min-w-0 items-center gap-1'>
            <h2 className='font-medium'>Agents</h2>
            <Button asChild variant='ghost' size='icon-sm'>
              <a
                href={settingsLink.href}
                target={settingsLink.target}
                rel={settingsLink.target ? 'noreferrer' : undefined}
                aria-label='AI provider settings'
                title='AI provider settings'
              >
                <SettingsIcon />
              </a>
            </Button>
          </div>
        )}
        <div className='flex shrink-0 items-center gap-1'>
          {!selectedFeature && !selectedAgentId ? (
            <>
              {showNotificationBell ? (
                <NotificationPopover
                  scope={{ kind: 'global' }}
                  onOpen={openNotification}
                />
              ) : null}
              {selectedConversationId ? (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type='button'
                        variant='outline'
                        size='icon-sm'
                        className='shrink-0'
                        aria-label='Conversation actions'
                        title='Conversation actions'
                      >
                        <MoreHorizontalIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align='end'>
                      <DropdownMenuItem
                        onSelect={() => {
                          setConversationName(selectedConversation?.title ?? '')
                          setConversationNameError(null)
                          setRenamingConversation(true)
                        }}
                      >
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant='destructive'
                        onSelect={() => {
                          setDeleteError(null)
                          setPendingDeleteConversation({
                            id: selectedConversationId,
                            title: selectedConversation?.title,
                          })
                        }}
                      >
                        Delete conversation
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    type='button'
                    variant='outline'
                    size='icon-sm'
                    className='shrink-0'
                    aria-label={
                      selectedConversation?.archivedAt
                        ? 'Un-settle conversation'
                        : 'Settle conversation'
                    }
                    title={
                      selectedConversation?.archivedAt
                        ? 'Un-settle conversation'
                        : 'Settle conversation'
                    }
                    disabled={Boolean(
                      selectedConversationId &&
                      settling.has(`conversation:${selectedConversationId}`),
                    )}
                    aria-busy={Boolean(
                      selectedConversationId &&
                      settling.has(`conversation:${selectedConversationId}`),
                    )}
                    onClick={() => void settleSelectedConversation()}
                  >
                    {selectedConversationId &&
                    settling.has(`conversation:${selectedConversationId}`) ? (
                      <LoaderIcon className='motion-safe:animate-spin' />
                    ) : (
                      <CheckIcon />
                    )}
                  </Button>
                </>
              ) : railIsEmpty ? null : (
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  className='h-7 shrink-0 gap-1 px-2 text-xs'
                  onClick={() => setTypePickerOpen(true)}
                >
                  <PlusIcon aria-hidden='true' className='size-3' />
                  New Agent
                </Button>
              )}
            </>
          ) : null}
          {selectedFeature && !selectedAgentId ? (
            <>
              {showNotificationBell ? (
                <NotificationPopover
                  scope={{ kind: 'feature', featureId: selectedFeature.id }}
                  onOpen={openNotification}
                />
              ) : null}
              <Button
                type='button'
                size='sm'
                variant='outline'
                className='h-7 shrink-0 gap-1 px-2 text-xs'
                onClick={() => void createAgent()}
                disabled={creatingAgent}
              >
                <PlusIcon aria-hidden='true' className='size-3' />
                {creatingAgent ? 'Creating…' : 'New agent'}
              </Button>
            </>
          ) : null}
          {selectedAgentId ? (
            <>
              {showNotificationBell && activeFeatureId ? (
                <NotificationPopover
                  scope={{
                    kind: 'agent',
                    featureId: activeFeatureId,
                    agentId: selectedAgentId,
                  }}
                  onOpen={openNotification}
                />
              ) : null}
              <Button
                type='button'
                variant='outline'
                size='icon-sm'
                className='shrink-0'
                aria-label='Manage agent'
                title='Manage agent'
                onClick={() => window.dispatchEvent(new Event('ac:manage-agent'))}
              >
                <MoreHorizontalIcon />
              </Button>
              <Button
                type='button'
                variant='outline'
                size='icon-sm'
                className='shrink-0'
                aria-label={
                  selectedAgent?.archivedAt ? 'Un-settle agent' : 'Settle agent'
                }
                title={selectedAgent?.archivedAt ? 'Un-settle agent' : 'Settle agent'}
                disabled={selectedAgentSettling}
                aria-busy={selectedAgentSettling}
                onClick={() => void completeSelectedAgent()}
              >
                {selectedAgentSettling ? (
                  <LoaderIcon className='motion-safe:animate-spin' />
                ) : (
                  <CheckIcon />
                )}
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {selectedConversationId && !selectedFeature && !selectedAgentId ? (
        <AgentConversationPane
          key={selectedConversationId}
          conversationId={selectedConversationId}
          onBack={closeConversation}
        />
      ) : selectedAgentId && currentFeature ? (
        <AgentCenterPage
          key={`${currentFeature.id}:${selectedAgentId}`}
          selectedFeature={currentFeature}
          selectionVersion={1}
          initialAgentId={selectedAgentId}
          compact
          initialMessage={pendingFeatureMessage}
          onInitialMessageSent={() => setPendingFeatureMessage(null)}
        />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !features ? (
        <FeatureListSkeleton />
      ) : railIsEmpty ? (
        <div className='flex min-h-0 flex-1 flex-col gap-3'>
          <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5'>
            <div className='mt-auto'>
              <NewAgentComposer onStarted={startedConversation} />
            </div>
            <AgentConversationErrors data={agentConversations} />
          </div>
        </div>
      ) : currentFeature ? (
        <div className='flex min-h-0 flex-1 flex-col gap-3'>
          {visibleAgents.length > 0 ? (
            <div className='relative'>
              <SearchIcon
                aria-hidden='true'
                className='pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground'
              />
              <Input
                type='search'
                aria-label='Search agents in this feature'
                placeholder='Search agents or messages…'
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className='h-8 bg-muted/40 pl-8 text-xs'
              />
            </div>
          ) : null}
          {actionError || featureDraftError ? (
            <p role='alert' className='text-xs text-destructive'>
              {actionError || featureDraftError}
            </p>
          ) : null}
          {creatingAgent ? (
            <div
              role='status'
              aria-live='polite'
              className='flex items-center gap-2 rounded-xl border border-border/70 bg-card/40 px-3 py-2.5'
            >
              <span
                className='size-1.5 shrink-0 animate-pulse rounded-full bg-info'
                aria-hidden='true'
              />
              <span className='text-sm font-medium text-foreground'>Working…</span>
              <span className='ml-auto text-xs text-muted-foreground'>
                Starting the agent
              </span>
            </div>
          ) : null}
          {filteredAgents.length === 0 && search ? (
            <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
              <p className='text-sm text-muted-foreground'>No agents match “{search}”.</p>
              <Button variant='outline' size='sm' onClick={() => setSearch('')}>
                Clear search
              </Button>
            </div>
          ) : filteredAgents.length > 0 ? (
            <>
              <ul
                aria-label='Agents'
                className='flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto'
              >
                {activeAgents.map((agent) => renderAgentRow(agent))}
              </ul>
              {completedAgents.length > 0 ? (
                <div className='mt-1 flex shrink-0 flex-col gap-1'>
                  <button
                    type='button'
                    onClick={() => setShowCompleted((open) => !open)}
                    aria-expanded={showCompleted}
                    className='flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/50'
                  >
                    <span className='font-medium'>Settled</span>
                    <span className='ml-auto tabular-nums'>{completedAgents.length}</span>
                    <ChevronRightIcon
                      aria-hidden='true'
                      className={cn(
                        'size-3.5 shrink-0 transition-transform',
                        showCompleted && 'rotate-90',
                      )}
                    />
                  </button>
                  {showCompleted ? (
                    <ul className='flex max-h-48 flex-col gap-1.5 overflow-y-auto'>
                      {completedAgents.map((agent) => renderAgentRow(agent))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
          {activeAgents.length === 0 && !search ? (
            <div className='mt-auto'>
              <AgentComposer
                variant='feature'
                value={newAgentMessage}
                onChange={updateNewAgentMessage}
                onCommand={() => undefined}
                attachments={featureAttachments}
                onAddAttachments={addFeatureAttachments}
                onRemoveAttachment={(index) =>
                  setFeatureAttachments((current) =>
                    current.filter((_, item) => item !== index),
                  )
                }
                onReplaceAttachment={(index, file) => {
                  const next = featureAttachments.map((item, itemIndex) =>
                    itemIndex === index ? file : item,
                  )
                  if (!attachmentsFit({ files: next })) {
                    setActionError(attachmentLimitError)
                    return
                  }
                  setActionError(null)
                  setFeatureAttachments(next)
                }}
                model={
                  featureModelSettings
                    ? {
                        settings: featureModelSettings,
                        modelId: featureModelId,
                        effort: featureEffort,
                        disabled: creatingAgent,
                        onChange: setFeatureModelId,
                        onEffortChange: setFeatureEffort,
                      }
                    : null
                }
                onSend={() => void startFeatureChat()}
                sendDisabled={
                  !featureAttachmentsReady ||
                  creatingAgent ||
                  (!newAgentMessage.trim() && featureAttachments.length === 0)
                }
                composerDisabled={creatingAgent || !featureAttachmentsReady}
                sending={creatingAgent}
                autoFocus
                ariaLabel='Message this feature'
                placeholder='Ask anything. @ files, $ skills, / commands'
                maxLength={12000}
              />
            </div>
          ) : null}
        </div>
      ) : (
        <div className='flex min-h-0 flex-1 flex-col gap-3'>
          <div className='relative'>
            <SearchIcon
              aria-hidden='true'
              className='pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground'
            />
            <Input
              type='search'
              aria-label='Search conversations'
              placeholder='Search conversations…'
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className='h-8 bg-muted/40 pl-8 text-xs'
            />
          </div>
          {actionError ? (
            <p role='alert' className='text-xs text-destructive'>
              {actionError}
            </p>
          ) : null}
          {setup.needsSetup && !props.docked && !props.hideSetupBanner ? (
            <div className='rounded-xl border border-warning/30 bg-warning/10 p-3'>
              <div className='flex items-start gap-2'>
                <WrenchIcon
                  aria-hidden='true'
                  className='mt-0.5 size-3.5 shrink-0 text-warning'
                />
                <div className='min-w-0 flex-1'>
                  <p className='text-xs font-medium'>Set up this project</p>
                  <p className='mt-0.5 text-[11px] text-muted-foreground'>
                    {setup.issues.length === 1
                      ? setup.issues[0]?.title
                      : `${setup.issues.length} setup issues found`}
                  </p>
                </div>
              </div>
              {setupProvider.loading ? null : setupProvider.ready ? (
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='mt-2 w-full'
                  disabled={startingSetup}
                  onClick={() => void startSetup()}
                >
                  {startingSetup ? 'Starting…' : 'Chat with setup agent'}
                </Button>
              ) : (
                <div className='mt-2 flex flex-col gap-1.5'>
                  <p className='text-[11px] text-muted-foreground'>
                    Add an AI provider to chat with the setup agent.
                  </p>
                  <Button asChild variant='outline' size='sm' className='w-full'>
                    <a href='#/agent-center/settings/general'>Add AI provider</a>
                  </Button>
                </div>
              )}
            </div>
          ) : null}
          {search && conversationEntries.length > 0 ? (
            <button
              type='button'
              className='self-end px-0.5 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground'
              onClick={() => setSearch('')}
            >
              Clear
            </button>
          ) : null}
          <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5'>
            <AgentConversationErrors data={agentConversations} />
            {conversationEntries.length === 0 ? (
              search ? (
                <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
                  <p className='text-sm text-muted-foreground'>
                    No conversations match “{search}”.
                  </p>
                  <Button variant='outline' size='sm' onClick={() => setSearch('')}>
                    Clear search
                  </Button>
                </div>
              ) : (
                <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
                  <p className='text-sm text-muted-foreground'>
                    No active conversations.
                  </p>
                  <p className='text-xs text-muted-foreground'>
                    Start one with New Agent.
                  </p>
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => setTypePickerOpen(true)}
                  >
                    <PlusIcon aria-hidden='true' />
                    New Agent
                  </Button>
                </div>
              )
            ) : (
              <ul aria-label='Conversations' className='flex flex-col gap-1.5'>
                {conversationEntries.map((entry) =>
                  entry.kind === 'feature'
                    ? renderFeatureRow(entry.feature)
                    : renderConversationRow(entry.conversation),
                )}
              </ul>
            )}
          </div>
          {settledConversations.length > 0 ? (
            <div className='flex shrink-0 flex-col gap-1 border-t border-border/60 pt-2'>
              <button
                type='button'
                onClick={() => setShowCompleted((open) => !open)}
                aria-expanded={showCompleted}
                className='flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/50'
              >
                <span className='font-medium'>Settled</span>
                <span className='ml-auto tabular-nums'>
                  {settledConversations.length}
                </span>
                <ChevronRightIcon
                  aria-hidden='true'
                  className={cn(
                    'size-3.5 shrink-0 transition-transform',
                    showCompleted && 'rotate-90',
                  )}
                />
              </button>
              {showCompleted ? (
                <ul
                  aria-label='Settled conversations'
                  className='flex max-h-48 flex-col gap-1.5 overflow-y-auto'
                >
                  {settledConversations.map((conversation) =>
                    renderConversationRow(conversation),
                  )}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
      {!props.docked ? (
        <div
          role='separator'
          aria-orientation='vertical'
          aria-label='Resize the agent sidebar'
          aria-valuemin={300}
          aria-valuemax={
            typeof window === 'undefined' ? 640 : Math.min(640, window.innerWidth - 360)
          }
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          onPointerDown={startSidebarResize}
          onKeyDown={resizeSidebarWithKeyboard}
          title='Drag to resize the agent sidebar'
          className={
            props.side === 'right'
              ? 'absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none'
              : 'absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none'
          }
        />
      ) : null}
      <AgentTypePicker
        open={typePickerOpen}
        onOpenChange={setTypePickerOpen}
        onStarted={startedConversation}
        onCreateFeature={props.onCreateFeature}
      />
      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingAgent) setPendingDelete(null)
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Delete settled agent?</DialogTitle>
            <DialogDescription>
              Delete “{pendingDelete?.name}” and its conversation? This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p role='alert' className='text-sm text-destructive'>
              {deleteError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={deletingAgent}
              onClick={() => setPendingDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type='button'
              variant='destructive'
              disabled={deletingAgent}
              onClick={() => void deleteCompletedAgent()}
            >
              {deletingAgent ? 'Deleting…' : 'Delete agent'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={renamingConversation}
        onOpenChange={(open) => {
          if (!open && !savingConversationName) setRenamingConversation(false)
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <form
            className='flex flex-col gap-4'
            onSubmit={(event) => {
              event.preventDefault()
              void saveConversationName()
            }}
          >
            <DialogHeader>
              <DialogTitle>Rename conversation</DialogTitle>
              <DialogDescription>
                Give this conversation a name you will recognise in the list.
              </DialogDescription>
            </DialogHeader>
            <Input
              aria-label='Conversation name'
              autoFocus
              maxLength={120}
              value={conversationName}
              disabled={savingConversationName}
              onChange={(event) => setConversationName(event.target.value)}
            />
            {conversationNameError ? (
              <p role='alert' className='text-sm text-destructive'>
                {conversationNameError}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type='button'
                variant='outline'
                disabled={savingConversationName}
                onClick={() => setRenamingConversation(false)}
              >
                Cancel
              </Button>
              <Button
                type='submit'
                disabled={savingConversationName || !conversationName.trim()}
              >
                {savingConversationName ? 'Saving…' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(pendingDeleteConversation)}
        onOpenChange={(open) => {
          if (!open && !deletingConversation) setPendingDeleteConversation(null)
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Delete conversation?</DialogTitle>
            <DialogDescription>
              Delete “{pendingDeleteConversation?.title ?? 'Untitled conversation'}” and
              its messages? This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p role='alert' className='text-sm text-destructive'>
              {deleteError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={deletingConversation}
              onClick={() => setPendingDeleteConversation(null)}
            >
              Cancel
            </Button>
            <Button
              type='button'
              variant='destructive'
              disabled={deletingConversation}
              onClick={() => void deleteConversation()}
            >
              {deletingConversation ? 'Deleting…' : 'Delete conversation'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {settleToast ? (
        <SettleToast title={settleToast.target.title} onUndo={() => void undoSettle()} />
      ) : null}
    </aside>
  )
}
