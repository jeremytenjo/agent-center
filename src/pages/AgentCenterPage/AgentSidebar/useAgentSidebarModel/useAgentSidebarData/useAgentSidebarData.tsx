import { useAgentSidebarWidth } from '../../../useAgentSidebarWidth/useAgentSidebarWidth'
import { useHostCapability } from '../../../../../utils/host/host/hostCapabilities'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../../../../utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'
import { useDraftAttachments } from '../../../../../modules/conversations/lib/useDraftAttachments/useDraftAttachments'
import { agentDraftKey } from '../../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { useOptimisticSettle } from '../../../../../modules/conversations/lib/useOptimisticSettle/useOptimisticSettle'
import {
  applyOptimisticConversationGroups,
  applyOptimisticFeatureAgents,
} from '../../../../../modules/conversations/lib/optimisticSettle/optimisticSettle'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useConnectedModelLabel } from '../../../../../modules/providers/lib/useConnectedModelLabel/useConnectedModelLabel'
import useSWR from 'swr'
import { SETUP_ASSISTANT_AGENT_TYPE_ID } from '../../../../../schemas/agentType.schema'
import {
  writeStoredAgentConversation,
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { useRailSelectionUrl } from '../../useRailSelectionUrl/useRailSelectionUrl'
import { apiGet } from '../../../../../utils/api/api/api'
import {
  type ListedAgent,
  type ListedAgentConversations,
  type ListedFeature,
} from '../../../agentCenterTypes'
import { filterAgentConversationGroups } from '../../../utils/agentCenterFormat'
import { type SettleRequest, type SettleTarget } from '../../../SettleToast/SettleToast'

type SidebarData = {
  features: ListedFeature[]
  agentConversations?: ListedAgentConversations
}

/**
 * The rail's features and conversations, refreshed on server events, with
 * pending settles applied and conversations limited to the open workspace.
 */
function useSidebarAgents(props: { workspace: AgentSidebarProps['workspace'] }) {
  const {
    data: agentsData,
    error: agentsRequestError,
    mutate: mutateAgents,
  } = useSWR<SidebarData>(
    '/api/agents/sidebar',
    (path) => apiGet<SidebarData>({ path }),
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
  const { pending: settling, run: runOptimisticSettle } = useOptimisticSettle()
  const features = useMemo(
    () =>
      applyOptimisticFeatureAgents({ features: agentsData?.features, pending: settling })
        .features,
    [agentsData?.features, settling],
  )
  const agentConversations = useMemo(() => {
    const raw = applyOptimisticConversationGroups({
      data: agentsData?.agentConversations,
      pending: settling,
    }).data
    if (!raw || !props.workspace) return raw
    const ws = props.workspace
    return {
      ...raw,
      groups: raw.groups.map((group) => ({
        ...group,
        conversations: group.conversations.filter((conversation) =>
          !conversation.workspaceId
            ? ws.id === 'main' ||
              conversation.typeId === SETUP_ASSISTANT_AGENT_TYPE_ID ||
              (conversation.typeId === 'task' && conversation.title === 'Project setup')
            : conversation.workspaceId === ws.id &&
              (conversation.workspaceBranch ?? null) === ws.branch,
        ),
      })),
    }
  }, [agentsData?.agentConversations, props.workspace, settling])
  const error = agentsRequestError
    ? agentsRequestError instanceof Error
      ? agentsRequestError.message
      : String(agentsRequestError)
    : null
  return {
    agentsData,
    agentsRequestError,
    mutateAgents,
    settling,
    runOptimisticSettle,
    features,
    agentConversations,
    error,
  }
}

/** The rail's delete, rename and settle dialogs, and the undo toast. */
function useSidebarDialogs() {
  const [newAgentOpen, setNewAgentOpen] = useState(false)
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
  const [pendingSettle, setPendingSettle] = useState<SettleRequest | null>(null)
  useEffect(() => {
    if (!settleToast) return
    const timer = window.setTimeout(() => setSettleToast(null), 8000)
    return () => window.clearTimeout(timer)
  }, [settleToast])
  return {
    newAgentOpen,
    setNewAgentOpen,
    pendingDelete,
    setPendingDelete,
    deletingAgent,
    setDeletingAgent,
    pendingDeleteConversation,
    setPendingDeleteConversation,
    deletingConversation,
    setDeletingConversation,
    renamingConversation,
    setRenamingConversation,
    conversationName,
    setConversationName,
    savingConversationName,
    setSavingConversationName,
    conversationNameError,
    setConversationNameError,
    deleteError,
    setDeleteError,
    settleToast,
    setSettleToast,
    pendingSettle,
    setPendingSettle,
  }
}

export function useAgentSidebarData(props: AgentSidebarProps) {
  const canDeleteConversations = useHostCapability('conversations.delete')
  const canRenameConversations = useHostCapability('conversations.rename')
  const canManageFeatureAgents = useHostCapability('featureAgents.manage')
  const { connectedModel } = useConnectedModelLabel()
  const agents = useSidebarAgents({ workspace: props.workspace })
  const { features, agentConversations } = agents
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
  const {
    urlFeatureId,
    setUrlFeatureId,
    urlAgentId,
    setUrlAgentId,
    selectedConversationId,
    setSelectedConversationId,
  } = useRailSelectionUrl()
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
  const dialogs = useSidebarDialogs()
  return {
    props,
    ...agents,
    ...dialogs,
    canDeleteConversations,
    canRenameConversations,
    canManageFeatureAgents,
    connectedModel,
    agentConversations,
    sidebarWidth,
    startSidebarResize,
    resizeSidebarWithKeyboard,
    selectedFeature,
    setSelectedFeature,
    selectedAgentId,
    setSelectedAgentId,
    appliedWorkspace,
    search,
    setSearch,
    messageMatches,
    setMessageMatches,
    agentConversationQuery,
    agentConversationGroups,
    showCompleted,
    setShowCompleted,
    actionError,
    setActionError,
    draftsVersion,
    setDraftsVersion,
    creatingAgent,
    setCreatingAgent,
    notificationsEnabled,
    newAgentMessage,
    setNewAgentMessage,
    featureAttachments,
    setFeatureAttachments,
    featureAttachmentsReady,
    featureDraftError,
    featureModelId,
    setFeatureModelId,
    featureEffort,
    setFeatureEffort,
    pendingFeatureMessage,
    setPendingFeatureMessage,
    urlFeatureId,
    setUrlFeatureId,
    urlAgentId,
    setUrlAgentId,
    selectedConversationId,
    setSelectedConversationId,
  }
}

export type AgentSidebarProps = {
  docked?: boolean
  /** Toggles Chat View from the open conversation's actions menu when in a project shell. */
  chatView?: { enabled: boolean; toggle: () => void }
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
}
