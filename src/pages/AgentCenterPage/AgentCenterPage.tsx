import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../lib/apiEvents/subscribeApiEvents/subscribeApiEvents'
import { featureChatAttachmentUrl } from '../../lib/featureChatAttachments/featureChatAttachments'
import { capitalizeName } from '../../lib/formatName'
import { useConversationQueue } from '../../hooks/useConversationQueue/useConversationQueue'
import {
  conversationItemImage,
  conversationItemText,
} from '../../components/ConversationMessage/ConversationMessage'
import {
  ConversationThread,
  groupConversationItems,
  type ConversationGroup,
} from '../../components/ConversationThread/ConversationThread'
import { AgentQuestionCard } from '../../components/AgentInteractionCards/AgentInteractionCards'
import { ConversationRow } from '../../components/ConversationRow/ConversationRow'
import {
  useOptimisticMessages,
  type OptimisticChatMessage,
} from '../../hooks/useOptimisticMessages/useOptimisticMessages'
import { useDraftAttachments } from '../../hooks/useDraftAttachments/useDraftAttachments'
import {
  attachmentLimitError,
  attachmentsFit,
  encodeAttachments,
} from '../../lib/chatAttachments/chatAttachments'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  noAiProviderLabel,
  useConnectedModelLabel,
} from '../../hooks/useConnectedModelLabel/useConnectedModelLabel'
import useSWR from 'swr'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react'
import {
  ArrowLeftIcon,
  CheckIcon,
  LoaderIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  GitBranchIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  WrenchIcon,
} from 'lucide-react'
import { Button } from '../../components/ui/button'
import { PinStateIcon } from '../../components/ui/PinStateIcon'
import { Input } from '../../components/ui/input'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import {
  EmptyState,
  ErrorState,
  Section,
  StatusBadge,
  Badge,
  formatStatusLabel,
} from '../../components/ui/Ui'
import {
  Card,
  CardContent,
  CardFooter,
  CardFooterActions,
  CardFooterHint,
  CardHeader,
} from '../../components/ui/card'
import { Skeleton } from '../../components/ui/skeleton'
import type { ComposerCommand } from '../../components/ComposerInput/ComposerInput'
import { FeaturePlanNotice } from '../../components/FeaturePlanNotice/FeaturePlanNotice'
import { SourceControlPanel } from '../../components/SourceControl/SourceControlPanel'
import {
  AgentComposer,
  type ComposerQueuedMessage,
} from '../../components/AgentComposer/AgentComposer'
import { AgentConversationPane } from '../../components/AgentConversationPane/AgentConversationPane'
import { AgentTypePicker } from '../../components/AgentTypePicker/AgentTypePicker'
import { SETUP_ASSISTANT_AGENT_TYPE_ID } from '../../schemas/agentType.schema'
import { useProjectSetup } from '../../hooks/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../hooks/useSetupProvider/useSetupProvider'
import { startProjectSetupChat } from '../../lib/projectSetup/projectSetup'
import {
  NotificationPopover,
  type NotificationItem,
} from '../../components/NotificationPopover/NotificationPopover'
import {
  OPEN_NOTIFICATION_EVENT,
  takePendingNotification,
  titleBarOwnsNotifications,
} from '../../lib/openNotificationEvent'
import { useConversation, type ConversationItem } from '../../hooks/useConversation'
import { useReviewerIdentity } from '../../hooks/useReviewerIdentity'
import { useFeatureTaskPlan } from '../../hooks/useFeatureTaskPlan/useFeatureTaskPlan'
import { resolveAgentModel } from '../../lib/agentModels'
import { sortFeaturesByStatus } from '../../lib/featureSort'
import { matchesSearchQuery } from '../../lib/searchText'
import { resolveNotificationTarget } from '../../lib/notificationTarget/notificationTarget'
import {
  agentConversationTimestamp,
  featureConversationTimestamp,
  sortSidebarConversations,
  type SidebarConversationEntry,
} from '../../lib/sidebarConversations'
import {
  agentDraftKey,
  clearAgentDraft,
  readAgentDraft,
  writeAgentDraft,
} from '../../lib/agentDrafts'
import {
  composerFocusEvent,
  requestComposerFocus,
} from '../../lib/composerFocus/composerFocus'
import {
  agentCenterSettingsLink,
  isEmbedded,
  standaloneAppUrl,
} from '../../lib/agentFeatureUrl'
import {
  readAgentChatParam,
  readAgentConversationParam,
  readStoredAgentConversation,
  writeStoredAgentConversation,
  readAgentFeatureParam,
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '../../lib/agentFeatureUrl'
import { cn } from '../../lib/utils'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../schemas/agentModel.schema'
import { apiDelete, apiGet, apiPost } from '../../utils/api'
import type { AgentRun } from '../../schemas/state.schema'

type ListedRun = AgentRun & {
  featureId: string
  featureTitle: string
  taskTitle: string
}
type ListedAgent = {
  id: string
  name: string
  goal?: string
  reasoningEffort?: string
  modelId: string
  startedAt?: string
  threadId?: string
  createdAt: string
  messageCount?: number
  lastActivityAt?: string
  lastAgentActivityAt?: string
  lastReadAt?: string
  pinnedAt?: string
  archivedAt?: string
  workingSince?: string
  worktreeBranch?: string
  lastError?: string
  status: 'working' | 'failed' | 'finished' | 'idle'
  unread: boolean
  busy: boolean
  active: boolean
}
type ListedAgentConversation = {
  id: string
  typeId: string
  typeName: string
  title?: string
  modelId: string
  effort: string
  workspaceId?: string
  workspaceBranch?: string
  messageCount: number
  workingSince?: string
  lastError?: string
  lastActivityAt?: string
  unread?: boolean
  pinnedAt?: string
  archivedAt?: string
  createdAt: string
  updatedAt: string
}
type ListedAgentConversationGroup = {
  typeId: string
  typeName: string
  archived: boolean
  conversations: ListedAgentConversation[]
}
type ListedAgentConversations = {
  groups: ListedAgentConversationGroup[]
  conversationErrors: { file: string; message: string }[]
  typesError: string | null
}
type ListedFeature = {
  id: string
  title: string
  description: string
  status: string
  tags: string[]
  taskProgress: { total: number; verified: number }
  blockerCount: number
  pinnedAt?: string
  agentCount: number
  activeAgentName: string | null
  activeAgentId?: string
  agents: ListedAgent[]
  updatedAt: string
}

type MergeReviewView = {
  id: string
  featureId: string
  featureTitle: string
  targetBranch: string
  planVersion: string
  revisionKey: string
  revisions: { taskId: string; revision: string }[]
  agentId: string
  notificationId: string
  status: 'awaiting-approval' | 'approved' | 'merged' | 'blocked' | 'superseded'
  summary: string
  createdAt: string
  updatedAt: string
  approval?: {
    approvedBy: string
    approvedAt: string
    planVersion: string
    revisionKey: string
  }
  mergedAt?: string
  mergedRevision?: string
  blockedReason?: string
}

type MergeReviewActionResponse = {
  status: 'approved' | 'merged' | 'blocked'
  review: MergeReviewView
  reason?: string
}

/** Resolve a notification to the agent conversation it belongs to. */
const mergeReviewStatusLabel: Record<MergeReviewView['status'], string> = {
  'awaiting-approval': 'Awaiting approval',
  approved: 'Approved',
  merged: 'Merged',
  blocked: 'Blocked',
  superseded: 'Superseded',
}

const mergeReviewTone = (props: {
  status: MergeReviewView['status']
}): 'warn' | 'review' | 'good' | 'bad' | 'neutral' => {
  if (props.status === 'merged') return 'good'
  if (props.status === 'approved') return 'review'
  if (props.status === 'blocked') return 'bad'
  if (props.status === 'awaiting-approval') return 'warn'
  return 'neutral'
}

function MergeReviewPanel(props: {
  featureId: string
  agentId: string
  className?: string
}) {
  const { reviewer } = useReviewerIdentity()
  const path = `/api/features/${encodeURIComponent(props.featureId)}/merge-reviews`
  const { data, mutate } = useSWR<{ reviews: MergeReviewView[] }>(
    path,
    (requestPath: string) =>
      apiGet<{ reviews: MergeReviewView[] }>({ path: requestPath }),
    {
      refreshInterval: 5000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
  const [busy, setBusy] = useState<'approve' | 'merge' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const review = useMemo(
    () =>
      (data?.reviews ?? [])
        .filter(
          (candidate) =>
            candidate.featureId === props.featureId &&
            candidate.agentId === props.agentId &&
            candidate.status !== 'superseded',
        )
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0],
    [data, props.featureId, props.agentId],
  )
  if (!review) return null
  const act = async (action: 'approve' | 'merge'): Promise<void> => {
    if (!reviewer) {
      setActionError('Set a git user.name or user.email so the approval has an author.')
      return
    }
    setBusy(action)
    setActionError(null)
    setActionNotice(null)
    try {
      const result = await apiPost<MergeReviewActionResponse>({
        path: `${path}/${encodeURIComponent(review.id)}/${action}`,
        body: {
          approvedBy: reviewer,
          expectedPlanVersion: review.planVersion,
          expectedRevisionKey: review.revisionKey,
        },
      })
      if (result.status === 'blocked')
        setActionError(result.reason ?? 'The merge could not proceed.')
      else if (result.status === 'merged')
        setActionNotice(
          result.review.mergedRevision
            ? `Merged ${result.review.mergedRevision.slice(0, 12)} into local main.`
            : 'Merged into local main.',
        )
      else setActionNotice('Merge approved. Confirm the local merge when you are ready.')
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }
  const canApprove = review.status === 'awaiting-approval' || review.status === 'blocked'
  const canMerge = review.status === 'approved'
  return (
    <Card className={cn('shrink-0 border-border/70 bg-card/60', props.className)}>
      <CardHeader className='gap-1.5 p-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <span className='flex items-center gap-1.5 text-sm font-medium'>
            <GitBranchIcon
              aria-hidden='true'
              className='size-3.5 text-muted-foreground'
            />
            Merge review
          </span>
          <Badge tone={mergeReviewTone({ status: review.status })}>
            {mergeReviewStatusLabel[review.status]}
          </Badge>
        </div>
        <p className='max-h-36 overflow-y-auto whitespace-pre-line text-xs text-muted-foreground text-pretty'>
          {review.summary}
        </p>
      </CardHeader>
      <CardContent className='flex flex-col gap-2 p-3 pt-0'>
        <dl className='grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs'>
          <dt className='text-muted-foreground'>Target</dt>
          <dd className='truncate'>local {review.targetBranch}</dd>
          <dt className='text-muted-foreground'>Plan</dt>
          <dd className='truncate font-mono text-[11px]'>{review.planVersion}</dd>
          <dt className='text-muted-foreground'>Revisions</dt>
          <dd className='flex flex-col gap-0.5'>
            {review.revisions.map((revision) => (
              <span key={revision.taskId} className='truncate font-mono text-[11px]'>
                {revision.taskId} {revision.revision.slice(0, 12)}
              </span>
            ))}
          </dd>
          {review.approval ? (
            <>
              <dt className='text-muted-foreground'>Approved by</dt>
              <dd className='truncate'>
                {review.approval.approvedBy} ·{' '}
                {new Date(review.approval.approvedAt).toLocaleString()}
              </dd>
            </>
          ) : null}
          {review.mergedRevision ? (
            <>
              <dt className='text-muted-foreground'>Merged</dt>
              <dd className='truncate font-mono text-[11px]'>
                {review.mergedRevision.slice(0, 12)}
              </dd>
            </>
          ) : null}
        </dl>
        {review.status === 'blocked' && review.blockedReason ? (
          <p role='alert' className='text-xs text-destructive text-pretty'>
            {review.blockedReason}
          </p>
        ) : null}
        {actionError ? (
          <p role='alert' className='text-xs text-destructive text-pretty'>
            {actionError}
          </p>
        ) : null}
        {actionNotice ? (
          <p role='status' className='text-xs text-success text-pretty'>
            {actionNotice}
          </p>
        ) : null}
      </CardContent>
      {canApprove || canMerge || !reviewer ? (
        <CardFooter className='p-3'>
          {!reviewer ? (
            <CardFooterHint>
              Set a git user.name or user.email to approve the merge.
            </CardFooterHint>
          ) : null}
          {canApprove || canMerge ? (
            <CardFooterActions>
              {review.status === 'awaiting-approval' || review.status === 'blocked' ? (
                <Button
                  type='button'
                  size='sm'
                  disabled={busy !== null || !reviewer}
                  onClick={() => void act('approve')}
                >
                  {busy === 'approve' ? 'Approving…' : 'Approve merge'}
                </Button>
              ) : null}
              {review.status === 'approved' ? (
                <Button
                  type='button'
                  size='sm'
                  variant='success'
                  disabled={busy !== null || !reviewer}
                  onClick={() => void act('merge')}
                >
                  {busy === 'merge' ? 'Merging…' : 'Merge into local main'}
                </Button>
              ) : null}
            </CardFooterActions>
          ) : null}
        </CardFooter>
      ) : null}
    </Card>
  )
}

const featureStatusDot = (status: string): string => {
  if (status === 'in_progress') return 'bg-info'
  if (status === 'review') return 'bg-warning'
  if (status === 'ready') return 'bg-review'
  if (status === 'done' || status === 'completed') return 'bg-success'
  return 'bg-muted-foreground/40'
}
type FeatureAgentSummary = {
  id: string
  name: string
  modelId: string
  reasoningEffort?: string
  threadId?: string
  workingSince?: string
  worktreeBranch?: string
  createdAt: string
}
type FeatureAgentsResponse = {
  agents: FeatureAgentSummary[]
  activeAgentId: string
}
const fetchFeatureAgents = (path: string): Promise<FeatureAgentsResponse> =>
  apiGet<FeatureAgentsResponse>({ path })

function formatAgentRelative(iso?: string): string {
  if (!iso) return 'No activity'
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return 'No activity'
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return 'Just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86_400)}d ago`
}

function formatAgentDuration(iso?: string): string {
  if (!iso) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000))
  if (!Number.isFinite(seconds)) return ''
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
}

function ConversationSkeleton() {
  return (
    <div role='status' aria-label='Loading conversation' className='flex flex-col gap-4'>
      <span className='sr-only'>Loading conversation…</span>
      <div aria-hidden='true' className='flex flex-col gap-5'>
        <div className='ml-auto max-w-[85%]'>
          <Skeleton className='h-9 w-24 rounded-2xl' />
        </div>
        <div className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-4/5' />
        </div>
        <div className='ml-auto max-w-[85%]'>
          <Skeleton className='h-9 w-32 rounded-2xl' />
        </div>
        <div className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-11/12' />
          <Skeleton className='h-4 w-3/5' />
        </div>
      </div>
    </div>
  )
}

function FeatureListSkeleton() {
  return (
    <div role='status' aria-label='Loading features' className='flex flex-col gap-3'>
      <span className='sr-only'>Loading features…</span>
      <Skeleton className='h-8 w-full' aria-hidden='true' />
      <div aria-hidden='true' className='flex flex-col gap-1.5'>
        {[0, 1, 2, 3, 4].map((item) => (
          <Skeleton key={item} className='h-14 w-full rounded-xl' />
        ))}
      </div>
    </div>
  )
}

function AgentCenterSkeleton() {
  return (
    <div role='status' aria-label='Loading agent runs' className='flex flex-col gap-6'>
      <span className='sr-only'>Loading agent runs…</span>
      <div aria-hidden='true' className='flex flex-col gap-2'>
        <Skeleton className='h-9 w-48' />
        <Skeleton className='h-4 w-64' />
      </div>
      <div aria-hidden='true' className='grid gap-4 lg:grid-cols-2'>
        <Card>
          <CardHeader>
            <Skeleton className='h-4 w-16' />
          </CardHeader>
          <CardContent className='flex flex-col gap-2'>
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className='flex items-center justify-between gap-3 rounded-md border border-border p-3'
              >
                <div className='flex flex-1 flex-col gap-2'>
                  <Skeleton className='h-4 w-1/2' />
                  <Skeleton className='h-3 w-3/4' />
                </div>
                <Skeleton className='h-5 w-20' />
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className='h-4 w-28' />
          </CardHeader>
          <CardContent>
            <Skeleton className='h-4 w-2/3' />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

const agentSidebarWidthKey = 'ac:agent-sidebar-width'

const clampAgentSidebarWidth = (value: number): number => {
  if (typeof window === 'undefined') return Math.max(300, Math.min(640, value))
  return Math.max(300, Math.min(value, Math.min(640, window.innerWidth - 360)))
}

const filterAgentConversationGroups = (
  data: ListedAgentConversations | null,
  query: string,
  messageMatches: Map<string, string>,
): ListedAgentConversationGroup[] =>
  (data?.groups ?? [])
    .map((group) => ({
      ...group,
      conversations: group.conversations.filter((conversation) =>
        !query
          ? true
          : Boolean(messageMatches.get(`conversation:${conversation.id}`)) ||
            matchesSearchQuery(
              [
                conversation.title ?? 'Untitled conversation',
                conversation.typeName,
                conversation.modelId,
              ].join(' '),
              query,
            ),
      ),
    }))
    .filter((group) => group.conversations.length > 0)

function AgentConversationErrors(props: { data: ListedAgentConversations | null }) {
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
    { refreshInterval: isEmbedded() ? 10_000 : 60_000, revalidateOnFocus: true },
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
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    if (typeof window === 'undefined') return 384
    try {
      const stored = Number(window.localStorage.getItem(agentSidebarWidthKey))
      return clampAgentSidebarWidth(
        Number.isFinite(stored) && stored > 0
          ? stored
          : Math.min(384, window.innerWidth * 0.4),
      )
    } catch {
      return 384
    }
  })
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
    if (isEmbedded()) return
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
    document.documentElement.style.setProperty(
      '--agent-sidebar-width',
      `${sidebarWidth}px`,
    )
    try {
      window.localStorage.setItem(agentSidebarWidthKey, String(sidebarWidth))
    } catch {
      /* optional */
    }
  }, [sidebarWidth])
  useEffect(() => {
    const onResize = (): void =>
      setSidebarWidth((current) => clampAgentSidebarWidth(current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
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

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = sidebarWidth
    const direction = props.side === 'right' ? -1 : 1
    const onMove = (move: PointerEvent): void =>
      setSidebarWidth(
        clampAgentSidebarWidth(startWidth + (move.clientX - startX) * direction),
      )
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp, { once: true })
  }
  const resizeSidebarWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const direction = props.side === 'right' ? -1 : 1
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setSidebarWidth((current) => clampAgentSidebarWidth(current - 16 * direction))
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      setSidebarWidth((current) => clampAgentSidebarWidth(current + 16 * direction))
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setSidebarWidth(clampAgentSidebarWidth(300))
    }
    if (event.key === 'End') {
      event.preventDefault()
      setSidebarWidth(clampAgentSidebarWidth(640))
    }
  }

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
            aria-label='Back to feature agents'
            title='Back to feature agents'
          >
            <ArrowLeftIcon aria-hidden='true' className='mt-1 size-4 shrink-0' />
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
            aria-label='Back to features'
            title={selectedFeature.title}
          >
            <ArrowLeftIcon aria-hidden='true' className='mt-0.5 size-4 shrink-0' />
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
            aria-label='Back to agent conversations'
            title={selectedConversation?.title ?? 'Untitled conversation'}
          >
            <ArrowLeftIcon aria-hidden='true' className='mt-0.5 size-4 shrink-0' />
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
                aria-label={
                  isEmbedded() ? 'Open Agent Center in a new tab' : 'AI provider settings'
                }
                title={
                  isEmbedded() ? 'Open Agent Center in a new tab' : 'AI provider settings'
                }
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
              ) : (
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
      ) : features.length === 0 &&
        !agentConversations?.groups.some((group) => group.conversations.length > 0) ? (
        <div className='flex min-h-0 flex-1 flex-col gap-3'>
          <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5'>
            <EmptyState
              title='No features yet'
              body='Create a feature to start a conversation, or start an agent conversation without one.'
              action={
                <div className='flex flex-wrap items-center justify-center gap-2'>
                  <Button size='sm' className='gap-1.5' onClick={props.onCreateFeature}>
                    <PlusIcon aria-hidden='true' />
                    New feature
                  </Button>
                  <Button
                    size='sm'
                    variant='outline'
                    className='gap-1.5'
                    onClick={() => setTypePickerOpen(true)}
                  >
                    <PlusIcon aria-hidden='true' />
                    New agent
                  </Button>
                </div>
              }
            />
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

type SettleTarget =
  | { kind: 'conversation'; conversationId: string; title: string }
  | { kind: 'agent'; feature: ListedFeature; agentId: string; title: string }

function settleKey(props: { target: SettleTarget }): string {
  return props.target.kind === 'conversation'
    ? `conversation:${props.target.conversationId}`
    : `agent:${props.target.feature.id}:${props.target.agentId}`
}

function SettleToast(props: { title: string; onUndo: () => void }) {
  if (typeof document === 'undefined') return null
  return createPortal(
    <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
      <div
        role='status'
        aria-live='polite'
        className='pointer-events-auto flex max-w-[min(440px,calc(100vw-32px))] items-center gap-3 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg'
      >
        <span className='min-w-0 truncate'>“{props.title}” settled</span>
        <Button
          type='button'
          size='xs'
          variant='ghost'
          className='shrink-0'
          onClick={props.onUndo}
        >
          Undo
        </Button>
      </div>
    </div>,
    document.body,
  )
}

export function AgentCenterPage(props: {
  selectedFeature?: ListedFeature | null
  selectionVersion?: number
  compact?: boolean
  initialAgentId?: string | null
  initialMessage?: { id: string; text: string; files: File[] } | null
  onInitialMessageSent?: () => void
}) {
  const {
    data: runsData,
    error: runsRequestError,
    mutate: mutateRuns,
  } = useSWR<{ runs: ListedRun[] }>(
    '/api/agents',
    (path) => apiGet<{ runs: ListedRun[] }>({ path }),
    { refreshInterval: 3000, revalidateOnFocus: true },
  )
  const runs = runsData?.runs ?? null
  const error = runsRequestError
    ? runsRequestError instanceof Error
      ? runsRequestError.message
      : String(runsRequestError)
    : null
  const [selected, setSelected] = useState<ListedRun | null>(() =>
    props.selectedFeature
      ? {
          id: 'feature',
          taskId: '',
          planVersion: '',
          status: 'completed',
          startedAt: new Date().toISOString(),
          featureId: props.selectedFeature.id,
          featureTitle: props.selectedFeature.title,
          taskTitle: '',
        }
      : null,
  )
  const appliedSelection = useRef<number | undefined>(
    props.selectedFeature ? props.selectionVersion : undefined,
  )
  const [message, setMessage] = useState('')
  const [mentionedFiles, setMentionedFiles] = useState<string[]>([])
  const [approvalBusy, setApprovalBusy] = useState<
    'accept' | 'acceptForSession' | 'decline' | null
  >(null)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  const [questionBusy, setQuestionBusy] = useState(false)
  const typedAnswerRef = useRef<((text: string) => void) | null>(null)
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [delivery, setDelivery] = useState('')
  useEffect(() => {
    if (!delivery) return
    const timer = window.setTimeout(() => setDelivery(''), 5000)
    return () => window.clearTimeout(timer)
  }, [delivery])
  const deliveryToast = delivery ? (
    <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
      <div
        role='status'
        aria-live='polite'
        className='pointer-events-auto max-w-[min(440px,calc(100vw-32px))] rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg'
      >
        <span className='whitespace-pre-line break-words'>{delivery}</span>
      </div>
    </div>
  ) : null
  const [sending, setSending] = useState(false)
  const [stopping, setStopping] = useState(false)
  const queuePaused = useRef(false)
  const [queueOpen, setQueueOpen] = useState(true)
  const [changingModel, setChangingModel] = useState(false)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(
    props.initialAgentId ?? null,
  )
  const draftAgentId = selected?.id === 'feature' ? selectedAgentId : selected?.id
  const {
    attachments,
    setAttachments,
    ready: attachmentsReady,
    error: attachmentDraftError,
  } = useDraftAttachments({
    draftKey:
      selected && draftAgentId ? agentDraftKey(selected.featureId, draftAgentId) : null,
  })
  const queueStorageKey =
    selected?.id === 'feature' && selectedAgentId
      ? `ac:agent-queue:${selected.featureId}:${selectedAgentId}`
      : null
  const {
    messages: queuedMessages,
    setMessages: setQueuedMessages,
    ready: queueReady,
    error: queueError,
  } = useConversationQueue({ queueKey: queueStorageKey })
  const [agentActionError, setAgentActionError] = useState<string | null>(null)
  const [agentDialogMode, setAgentDialogMode] = useState<'manage' | null>(null)
  const [creatingAgent, setCreatingAgent] = useState(false)
  const [liveStartedAt, setLiveStartedAt] = useState<string | null>(null)
  const [savingAgent, setSavingAgent] = useState(false)
  const [agentFormError, setAgentFormError] = useState<string | null>(null)
  const [deleteAgentOpen, setDeleteAgentOpen] = useState(false)
  const [sourceControlOpen, setSourceControlOpen] = useState(false)
  const [sourceControlBusy, setSourceControlBusy] = useState(false)
  const [sourceControlToast, setSourceControlToast] = useState<{
    ok: boolean
    text: string
    preview?: string
  } | null>(null)
  const sourceControlBasePath =
    selected?.id === 'feature' && selectedAgentId
      ? `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/source-control`
      : '/api/source-control'
  const { data: sourceControlStatus, mutate: mutateSourceControlStatus } = useSWR<{
    isRepo: boolean
    changedFiles: number
  }>(
    selected ? `${sourceControlBasePath}/status` : null,
    (path: string) => apiGet<{ isRepo: boolean; changedFiles: number }>({ path }),
    {
      refreshInterval: 5000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
  useEffect(() => {
    const onChange = (): void => {
      void mutateSourceControlStatus()
    }
    window.addEventListener('source-control-changed', onChange)
    return () => window.removeEventListener('source-control-changed', onChange)
  }, [mutateSourceControlStatus])
  useEffect(() => {
    if (!sourceControlToast) return
    const timer = window.setTimeout(() => setSourceControlToast(null), 5000)
    return () => window.clearTimeout(timer)
  }, [sourceControlToast])
  const modelTriggerRef = useRef<HTMLButtonElement>(null)
  const [agentModelSettings, setAgentModelSettings] =
    useState<AgentModelSettingsView | null>(null)
  const [agentModelSettingsError, setAgentModelSettingsError] = useState<string | null>(
    null,
  )
  const fileInput = useRef<HTMLInputElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const [atBottom, setAtBottom] = useState(true)
  const wasAgentBusy = useRef(false)
  const refresh = useCallback(() => {
    void mutateRuns()
  }, [mutateRuns])
  useEffect(() => {
    if (props.selectedFeature && appliedSelection.current !== props.selectionVersion) {
      appliedSelection.current = props.selectionVersion
      setSelected({
        id: 'feature',
        taskId: '',
        planVersion: '',
        status: 'completed',
        startedAt: new Date().toISOString(),
        featureId: props.selectedFeature.id,
        featureTitle: props.selectedFeature.title,
        taskTitle: '',
      })
    }
  }, [props.selectedFeature, props.selectionVersion])
  const agentsFeatureId = selected?.id === 'feature' ? selected.featureId : null
  const { plan: featureTaskPlan } = useFeatureTaskPlan({
    featureId: selected?.featureId ?? null,
  })
  const agentsPath = agentsFeatureId
    ? `/api/features/${encodeURIComponent(agentsFeatureId)}/chat-agents`
    : null
  const {
    data: featureAgentsData,
    error: featureAgentsRequestError,
    mutate: mutateFeatureAgents,
  } = useSWR<FeatureAgentsResponse>(agentsPath, fetchFeatureAgents, {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  })
  const featureAgents = featureAgentsData ?? null
  const agentError = featureAgentsRequestError
    ? featureAgentsRequestError instanceof Error
      ? featureAgentsRequestError.message
      : String(featureAgentsRequestError)
    : null
  useEffect(() => {
    setSelectedAgentId(null)
  }, [agentsFeatureId])
  useEffect(() => {
    if (!featureAgents) return
    setSelectedAgentId((current) => {
      if (
        props.initialAgentId &&
        featureAgents.agents.some((agent) => agent.id === props.initialAgentId)
      )
        return props.initialAgentId
      return current && featureAgents.agents.some((agent) => agent.id === current)
        ? current
        : featureAgents.activeAgentId
    })
  }, [featureAgents, props.initialAgentId])
  useEffect(() => {
    const focus = (): void => composerRef.current?.focus()
    window.addEventListener(composerFocusEvent, focus)
    return () => window.removeEventListener(composerFocusEvent, focus)
  }, [])

  const { conversation, conversationError, mutateConversation } = useConversation({
    featureId: selected?.featureId ?? null,
    agentId: selected?.id === 'feature' ? selectedAgentId : null,
    runId: selected && selected.id !== 'feature' ? selected.id : null,
  })

  const [hiddenMessageIds, setHiddenMessageIds] = useState<string[]>([])
  const conversationItems = useMemo(
    () =>
      (conversation?.history?.turns ?? [])
        .flatMap((turn) =>
          turn.items.map((item) => ({
            ...item,
            createdAt:
              item.createdAt ??
              (turn as { createdAt?: string }).createdAt ??
              (turn as { startedAt?: string }).startedAt,
          })),
        )
        .filter(
          (item) =>
            !hiddenMessageIds.includes(item.id) &&
            ([
              'userMessage',
              'agentMessage',
              'errorMessage',
              'imageView',
              'imageGeneration',
              'commandExecution',
              'fileChange',
              'mcpToolCall',
              'webSearch',
              'reasoning',
            ].includes(item.type) ||
              Boolean(conversationItemImage(item))),
        ),
    [conversation?.history, hiddenMessageIds],
  )
  const recordedUserMessages = useMemo(
    () =>
      conversationItems
        .filter((item) => item.type === 'userMessage')
        .map((item) => ({ text: conversationItemText(item) })),
    [conversationItems],
  )
  const optimistic = useOptimisticMessages({ recorded: recordedUserMessages })

  useEffect(() => {
    if (!stickToBottom.current) return
    const frame = window.requestAnimationFrame(() => {
      const element = messagesRef.current
      if (element) element.scrollTop = element.scrollHeight
    })
    return () => window.cancelAnimationFrame(frame)
  }, [conversation, optimistic.messages.length])

  useEffect(() => {
    if (!conversation?.busy) {
      setLiveStartedAt(null)
      return
    }
    setLiveStartedAt((current) => current ?? new Date().toISOString())
  }, [conversation?.busy])

  const markAgentRead = useCallback((): void => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId) return
    void apiPost({
      path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/inbox`,
      body: { action: 'read' },
    }).catch(() => undefined)
  }, [selected, selectedAgentId])
  useEffect(() => {
    markAgentRead()
  }, [markAgentRead])
  useEffect(() => {
    if (!conversation) return
    const busy = Boolean(conversation.busy)
    if (wasAgentBusy.current && !busy) markAgentRead()
    wasAgentBusy.current = busy
  }, [conversation, markAgentRead])
  useEffect(() => {
    const onFocus = (): void => markAgentRead()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [markAgentRead])

  useEffect(() => {
    if (!selected || !draftAgentId) {
      setMessage('')
      return
    }
    setMessage(readAgentDraft(selected.featureId, draftAgentId))
    wasAgentBusy.current = false
  }, [selected?.featureId, draftAgentId])
  const refreshAgentModels = useCallback(async (): Promise<void> => {
    try {
      setAgentModelSettings(
        await apiGet<AgentModelSettingsView>({ path: '/api/agent-models' }),
      )
      setAgentModelSettingsError(null)
    } catch (failure) {
      setAgentModelSettingsError(
        failure instanceof Error ? failure.message : String(failure),
      )
    }
  }, [])
  useEffect(() => {
    void refreshAgentModels()
    const onChange = (): void => {
      void refreshAgentModels()
    }
    window.addEventListener('agent-models-changed', onChange)
    window.addEventListener('focus', onChange)
    return () => {
      window.removeEventListener('agent-models-changed', onChange)
      window.removeEventListener('focus', onChange)
    }
  }, [refreshAgentModels])

  const updateMessage = (value: string): void => {
    setMessage(value)
    if (selected && draftAgentId) writeAgentDraft(selected.featureId, draftAgentId, value)
  }
  const addMentionedFile = (path: string): void => {
    setMentionedFiles((current) =>
      current.includes(path) ? current : [...current, path],
    )
  }
  const removeMentionedFile = (path: string): void => {
    setMentionedFiles((current) => current.filter((item) => item !== path))
  }

  const answerQuestion = async (answer: unknown): Promise<void> => {
    if (
      !selected ||
      selected.id !== 'feature' ||
      !selectedAgentId ||
      !conversation?.question
    )
      return
    setQuestionBusy(true)
    setQuestionError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/questions/${encodeURIComponent(conversation.question.id)}`,
        body: answer,
      })
      await mutateConversation()
    } catch (failure) {
      setQuestionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setQuestionBusy(false)
    }
  }
  const respondToApproval = async (
    decision: 'accept' | 'acceptForSession' | 'decline',
  ): Promise<void> => {
    if (
      !selected ||
      selected.id !== 'feature' ||
      !selectedAgentId ||
      !conversation?.approval
    )
      return
    setApprovalBusy(decision)
    setApprovalError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/approvals/${encodeURIComponent(conversation.approval.id)}`,
        body: { decision },
      })
      await mutateConversation()
    } catch (failure) {
      setApprovalError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setApprovalBusy(null)
    }
  }
  const enqueueMessage = (text: string, files: File[]): void => {
    const value = text.trim()
    if (!value && files.length === 0) return
    setQueuedMessages((current) => [
      ...current,
      {
        id: `queued-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        text: value,
        files,
      },
    ])
    setQueueOpen(true)
    setMessage('')
    if (selected && draftAgentId) clearAgentDraft(selected.featureId, draftAgentId)
    setAttachments([])
    setMentionedFiles([])
    window.setTimeout(() => composerRef.current?.focus(), 0)
  }
  const updateQueuedMessage = (id: string, text: string): void => {
    setQueuedMessages((current) =>
      current.map((item) => (item.id === id ? { ...item, text } : item)),
    )
  }
  const removeQueuedMessage = (id: string): void =>
    setQueuedMessages((current) => current.filter((item) => item.id !== id))
  const sendQueuedNow = (message: ComposerQueuedMessage): void => {
    setQueuedMessages((current) => current.filter((item) => item.id !== message.id))
    void send({ text: message.text, files: message.files, force: true })
  }
  const steerQueuedMessages = async (): Promise<void> => {
    if (queuedMessages.length === 0) return
    const batch = queuedMessages
    setQueuedMessages([])
    for (const message of batch)
      await send({ text: message.text, files: message.files, force: true })
  }
  const stopAgent = async (): Promise<void> => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId || stopping) return
    queuePaused.current = true
    setStopping(true)
    setDelivery('')
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/stop`,
        body: {},
      })
      await mutateConversation()
    } catch (failure) {
      setDelivery(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setStopping(false)
      window.setTimeout(() => composerRef.current?.focus(), 0)
    }
  }
  const handleMessagesScroll = (): void => {
    const element = messagesRef.current
    if (!element) return
    const bottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    stickToBottom.current = bottom
    setAtBottom(bottom)
  }
  const scrollToLatest = (): void => {
    stickToBottom.current = true
    setAtBottom(true)
    const element = messagesRef.current
    if (element) element.scrollTop = element.scrollHeight
    window.setTimeout(() => composerRef.current?.focus(), 0)
  }
  const send = async (override?: {
    text: string
    files?: File[]
    force?: boolean
  }): Promise<void> => {
    const text = (override?.text ?? message).trim()
    const filesToSend = override?.files ?? attachments
    const mentions = override ? [] : mentionedFiles
    if (
      !selected ||
      !conversation ||
      changingModel ||
      (selected.id === 'feature' && !selectedAgentId) ||
      (!text && filesToSend.length === 0 && mentions.length === 0)
    )
      return
    const outgoing = [text, ...mentions.map((path) => `@${path}`)]
      .filter(Boolean)
      .join(' ')
    stickToBottom.current = true
    queuePaused.current = false
    if (!override?.force && (sending || conversation.busy)) {
      enqueueMessage(outgoing, filesToSend)
      return
    }
    const optimisticId = optimistic.append({
      text: outgoing,
      files: filesToSend,
    })
    if (!override) {
      setMessage('')
      if (draftAgentId) clearAgentDraft(selected.featureId, draftAgentId)
      setAttachments([])
      setMentionedFiles([])
    }
    setDelivery('')
    setSending(true)
    try {
      const { attachments: files } = await encodeAttachments({
        files: filesToSend,
      })
      await apiPost({
        path:
          selected.id === 'feature'
            ? `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId ?? '')}/messages`
            : `/api/features/${encodeURIComponent(selected.featureId)}/agents/${selected.id}/messages`,
        body: { message: outgoing, attachments: files },
      })
      await mutateConversation()
    } catch (failure) {
      optimistic.markFailed(
        optimisticId,
        failure instanceof Error ? failure.message : String(failure),
      )
    } finally {
      setSending(false)
      if (agentsPath) void mutateFeatureAgents()
      window.setTimeout(() => composerRef.current?.focus(), 0)
    }
  }
  const initialMessageSent = useRef<string | null>(null)
  useEffect(() => {
    if (
      !props.initialMessage ||
      !conversation ||
      sending ||
      initialMessageSent.current === props.initialMessage.id
    )
      return
    initialMessageSent.current = props.initialMessage.id
    void send({
      text: props.initialMessage.text,
      files: props.initialMessage.files,
    }).finally(() => props.onInitialMessageSent?.())
  }, [props.initialMessage, conversation, sending])
  useEffect(() => {
    if (
      !queueReady ||
      !conversation ||
      conversation.busy ||
      sending ||
      queuePaused.current ||
      queuedMessages.length === 0
    )
      return
    const [next] = queuedMessages
    setQueuedMessages((current) => current.filter((item) => item.id !== next.id))
    void send({ text: next.text, files: next.files })
  }, [conversation?.busy, sending, queuedMessages.length])
  const enabledModels: AgentModelSummary[] =
    agentModelSettings?.models.filter((model) => model.enabled) ?? []
  const activeModel = resolveAgentModel({
    models: enabledModels,
    defaultModelId: agentModelSettings?.defaultModelId ?? '',
    id: conversation?.model,
  })
  const activeRuntime = activeModel?.runtime ?? conversation?.runtime ?? 'codex'
  const changeModel = async (modelId: string): Promise<void> => {
    if (
      selected?.id !== 'feature' ||
      !selectedAgentId ||
      !conversation ||
      changingModel ||
      modelId === conversation.model ||
      !enabledModels.some((model) => model.id === modelId)
    )
      return
    const target = enabledModels.find((model) => model.id === modelId)
    const label = target?.label ?? modelId
    setChangingModel(true)
    setDelivery(`Handing off the conversation to ${label}…`)
    try {
      const result = await apiPost<{ handedOff?: boolean }>({
        path: `/api/features/${encodeURIComponent(selected.featureId)}/chat-agents/${encodeURIComponent(selectedAgentId)}/model`,
        body: { model: modelId },
      })
      await mutateConversation()
      void mutateFeatureAgents()
      setDelivery(
        result.handedOff
          ? `Conversation handed off to ${label}.`
          : `Model changed to ${label}.`,
      )
    } catch (failure) {
      await mutateConversation()
      setDelivery(
        `Could not hand off the conversation: ${failure instanceof Error ? failure.message : String(failure)}`,
      )
    } finally {
      setChangingModel(false)
    }
  }
  const selectedAgent = featureAgents?.agents.find(
    (agent) => agent.id === selectedAgentId,
  )
  const agentPath = (suffix = ''): string =>
    `/api/features/${encodeURIComponent(selected?.featureId ?? '')}/chat-agents${suffix}`
  const createAgent = async (): Promise<void> => {
    if (!selected || selected.id !== 'feature' || creatingAgent) return
    setCreatingAgent(true)
    setAgentActionError(null)
    try {
      const result = await apiPost<FeatureAgentsResponse>({
        path: agentPath(),
        body: { name: 'New agent' },
      })
      await mutateFeatureAgents(result, { revalidate: false })
      setSelectedAgentId(result.activeAgentId)
      requestComposerFocus()
      setMessage('')
      setMentionedFiles([])
      setDelivery('')
    } catch (failure) {
      setAgentActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreatingAgent(false)
    }
  }
  const openManageAgent = (): void => {
    if (!selectedAgent) return
    setAgentDialogMode('manage')
    setAgentFormError(null)
  }
  useEffect(() => {
    const manage = (): void => openManageAgent()
    window.addEventListener('ac:manage-agent', manage)
    return () => window.removeEventListener('ac:manage-agent', manage)
  }, [openManageAgent])
  const changeEffort = async (effort: string): Promise<void> => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId) return
    setAgentActionError(null)
    try {
      await mutateFeatureAgents(
        await apiPost<FeatureAgentsResponse>({
          path: agentPath(`/${selectedAgentId}/effort`),
          body: { effort },
        }),
        { revalidate: false },
      )
    } catch (failure) {
      setAgentActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const generatePushCommit = async (): Promise<void> => {
    if (sourceControlBusy || !sourceControlStatus?.changedFiles) return
    setSourceControlBusy(true)
    let generatedMessage = ''
    try {
      const generated = await apiPost<{ message: string }>({
        path: `${sourceControlBasePath}/generate-message`,
        body: {},
      })
      generatedMessage = generated.message
      await apiPost({
        path: `${sourceControlBasePath}/commit`,
        body: { message: generated.message },
      })
      await apiPost({ path: `${sourceControlBasePath}/push`, body: {} })
      await mutateSourceControlStatus()
      setSourceControlToast({
        ok: true,
        text: 'Committed and pushed.',
        preview: generated.message,
      })
    } catch (failure) {
      setSourceControlToast({
        ok: false,
        text: failure instanceof Error ? failure.message : String(failure),
        ...(generatedMessage ? { preview: generatedMessage } : {}),
      })
    } finally {
      setSourceControlBusy(false)
    }
  }
  const runComposerCommand = (command: ComposerCommand): void => {
    if (!selected) return
    if (command === 'model') {
      modelTriggerRef.current?.click()
      return
    }
    if (command === 'source-control') {
      setSourceControlOpen(true)
      return
    }
    if (command === 'new-agent') {
      void createAgent()
      return
    }
    if (command === 'attach') {
      fileInput.current?.click()
      return
    }
    if (command === 'clear') {
      updateMessage('')
      setMentionedFiles([])
      if (draftAgentId) clearAgentDraft(selected.featureId, draftAgentId)
      return
    }
    if (command === 'settings') {
      if (isEmbedded())
        window.open(
          standaloneAppUrl('#/agent-center/settings/general'),
          '_blank',
          'noopener',
        )
      else window.location.hash = '#/agent-center/settings/general'
      return
    }
    if (command === 'feature') {
      if (isEmbedded())
        window.open(
          standaloneAppUrl(
            `#/features/${encodeURIComponent(selected.featureId)}/summary`,
          ),
          '_blank',
          'noopener',
        )
      else
        window.location.hash = `#/features/${encodeURIComponent(selected.featureId)}/summary`
      return
    }
    if (command === 'review') {
      updateMessage(
        'Review the current changes in this feature. Report correctness issues, risks, missing tests, and concrete fixes.',
      )
      window.setTimeout(() => composerRef.current?.focus(), 0)
      return
    }
    if (command === 'plan') {
      updateMessage(
        'Break this work into a step-by-step implementation plan with file-level changes, risks, and verification steps.',
      )
      window.setTimeout(() => composerRef.current?.focus(), 0)
      return
    }
    if (command === 'summarize') {
      updateMessage(
        'Summarize the current state of this feature: what is done, open decisions, blockers, and the next actions.',
      )
      window.setTimeout(() => composerRef.current?.focus(), 0)
    }
  }
  const removeAgent = async (): Promise<void> => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId) return
    setSavingAgent(true)
    setAgentFormError(null)
    try {
      const result = await apiDelete<FeatureAgentsResponse>({
        path: agentPath(`/${selectedAgentId}`),
        body: {},
      })
      await mutateFeatureAgents(result, { revalidate: false })
      setDeleteAgentOpen(false)
      setSelectedAgentId(null)
      writeAgentCenterParams({ agentId: null }, { replace: true })
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      setMessage('')
      setAttachments([])
      setMentionedFiles([])
      setDelivery('')
    } catch (failure) {
      setAgentFormError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingAgent(false)
    }
  }
  useEffect(() => {
    if (attachmentDraftError || queueError)
      setDelivery(attachmentDraftError || queueError || '')
  }, [attachmentDraftError, queueError])
  const isFeatureConversation = selected?.id === 'feature'
  const canCompose =
    !changingModel &&
    conversation !== undefined &&
    (isFeatureConversation
      ? Boolean(selectedAgentId) &&
        Boolean(activeModel) &&
        // Per-turn runtimes start a session on the first message.
        (activeRuntime === 'dsh' ||
          activeRuntime === 'claude' ||
          Boolean(conversation.run.threadId))
      : Boolean(conversation.run.threadId))
  const imageFeatureId = selected?.featureId ?? ''
  const imageAgentId =
    selected?.id === 'feature'
      ? selectedAgentId
      : (selected?.agentId ?? conversation?.agent?.id ?? null)
  const addAttachments = (files: File[]): void => {
    if (!attachmentsFit({ files: [...attachments, ...files] })) {
      setDelivery(attachmentLimitError)
      return
    }
    setAttachments((current) => [...current, ...files])
  }
  const editMessage = async (
    text: string,
    attachmentNames: string[] = [],
  ): Promise<void> => {
    setMessage(text)
    if (selected && draftAgentId) writeAgentDraft(selected.featureId, draftAgentId, text)
    window.setTimeout(() => composerRef.current?.focus(), 0)
    if (!selected || attachmentNames.length === 0) return
    try {
      const files = (
        await Promise.all(
          attachmentNames.slice(0, 5).map(async (name) => {
            const attachment = featureChatAttachmentUrl({
              featureId: selected.featureId,
              token: name,
            })
            const response = await fetch(attachment.url)
            if (!response.ok) return null
            const blob = await response.blob()
            return new File([blob], attachment.name, {
              type: blob.type || 'application/octet-stream',
            })
          }),
        )
      ).filter((file): file is File => Boolean(file))
      if (files.length > 0) addAttachments(files)
    } catch {
      /* missing attachments are ignored */
    }
  }
  const retryMessage = async (text: string, attachmentNames: string[]): Promise<void> => {
    if (!selected) return
    let files: File[] = []
    if (attachmentNames.length > 0) {
      try {
        files = (
          await Promise.all(
            attachmentNames.slice(0, 5).map(async (name) => {
              const attachment = featureChatAttachmentUrl({
                featureId: selected.featureId,
                token: name,
              })
              const response = await fetch(attachment.url)
              if (!response.ok) throw new Error(`Could not load ${attachment.name}.`)
              const blob = await response.blob()
              return new File([blob], attachment.name, {
                type: blob.type || 'application/octet-stream',
              })
            }),
          )
        ).filter((file): file is File => Boolean(file))
      } catch (error) {
        setDelivery(error instanceof Error ? error.message : String(error))
        return
      }
    }
    await send({ text, files, force: true })
  }
  const regenerate = (): void => {
    const last = (conversation?.history?.turns ?? [])
      .flatMap((turn) =>
        turn.items.map((item) => ({
          ...item,
          createdAt:
            item.createdAt ??
            (turn as { createdAt?: string }).createdAt ??
            (turn as { startedAt?: string }).startedAt,
        })),
      )
      .filter((item) => item.type === 'userMessage')
      .at(-1)
    const text =
      last?.text ??
      last?.content
        ?.filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join('\n') ??
      ''
    if (text) void send({ text, force: true })
  }
  const deleteMessage = (id: string): void =>
    setHiddenMessageIds((current) => [...new Set([...current, id])])
  const deleteOptimistic = (id: string): void => optimistic.remove(id)
  useEffect(() => {
    const target = new URLSearchParams(window.location.search).get('message')
    if (!target) return
    const element = document.getElementById(`message-${target}`)
    if (element) element.scrollIntoView({ block: 'center' })
  }, [conversation?.history, hiddenMessageIds])
  const retryOptimistic = (item: OptimisticChatMessage): void => {
    optimistic.remove(item.id)
    void send({ text: item.text, files: item.files, force: true })
  }
  const copyTranscript = async (): Promise<void> => {
    const lines = (conversation?.history?.turns ?? [])
      .flatMap((turn) =>
        turn.items.map((item) => ({
          ...item,
          createdAt:
            item.createdAt ??
            (turn as { createdAt?: string }).createdAt ??
            (turn as { startedAt?: string }).startedAt,
        })),
      )
      .map((item) => {
        if (!['userMessage', 'agentMessage', 'errorMessage'].includes(item.type))
          return ''
        const text =
          item.text ??
          item.content
            ?.filter((part) => part.type === 'text')
            .map((part) => part.text ?? '')
            .join('\n') ??
          ''
        if (!text.trim()) return ''
        return `${item.type === 'userMessage' ? 'You' : item.type === 'errorMessage' ? 'Error' : 'Agent'}: ${text.trim()}`
      })
      .filter(Boolean)
    if (lines.length === 0) {
      setDelivery('No messages to copy yet.')
      return
    }
    await navigator.clipboard?.writeText(lines.join('\n\n'))
    setDelivery('Transcript copied.')
  }
  const conversationGroups: ConversationGroup[] = useMemo(
    () => groupConversationItems(conversationItems),
    [conversationItems],
  )

  const lastGroup = conversationGroups[conversationGroups.length - 1]
  // A pinned task list keeps the working line below it, not above the activity group.
  const workingInActivity = Boolean(
    !featureTaskPlan &&
    conversation?.busy &&
    !conversation.question &&
    !conversation.approval &&
    lastGroup &&
    'activity' in lastGroup,
  )
  const workingStartedAt =
    selectedAgent?.workingSince ??
    liveStartedAt ??
    (selected?.id !== 'feature' ? conversation?.run.startedAt : undefined)

  const composerProps = {
    value: message,
    onChange: updateMessage,
    onCommand: runComposerCommand,
    mentionedFiles,
    onMentionFile: addMentionedFile,
    onRemoveMention: removeMentionedFile,
    attachments,
    onAddAttachments: addAttachments,
    onRemoveAttachment: (index: number) =>
      setAttachments((current) => current.filter((_, item) => item !== index)),
    onReplaceAttachment: (index: number, file: File) => {
      const next = attachments.map((item, itemIndex) =>
        itemIndex === index ? file : item,
      )
      if (!attachmentsFit({ files: next })) {
        setDelivery(attachmentLimitError)
        return
      }
      setDelivery('')
      setAttachments(next)
    },
    model:
      conversation && agentModelSettings && isFeatureConversation
        ? {
            settings: agentModelSettings,
            modelId: conversation.model,
            effort: selectedAgent?.reasoningEffort ?? 'medium',
            disabled: sending || changingModel,
            triggerRef: modelTriggerRef,
            onChange: (modelId: string) => void changeModel(modelId),
            onEffortChange: (effort: string) => void changeEffort(effort),
          }
        : null,
    sourceControl: isFeatureConversation
      ? {
          visible: true,
          busy: sourceControlBusy,
          changedFiles: sourceControlStatus?.changedFiles,
          onOpen: () => setSourceControlOpen(true),
          onRefresh: () => void mutateSourceControlStatus(),
          onGeneratePush: () => void generatePushCommit(),
        }
      : null,
    queued: {
      messages: queuedMessages,
      open: queueOpen,
      disabled: sending,
      onToggle: () => setQueueOpen((open) => !open),
      onUpdate: updateQueuedMessage,
      onDelete: removeQueuedMessage,
      onSend: sendQueuedNow,
      onSendAll: () => void steerQueuedMessages(),
      onSteer: () => void steerQueuedMessages(),
    },
    onSend: () => {
      // While a question is open, what is typed answers it.
      if (conversation?.question && typedAnswerRef.current && message.trim()) {
        typedAnswerRef.current(message.trim())
        updateMessage('')
        return
      }
      void send()
    },
    sendDisabled:
      !(conversation?.question && message.trim() && canCompose) &&
      (!queueReady ||
        !attachmentsReady ||
        !canCompose ||
        sending ||
        (!message.trim() && attachments.length === 0 && mentionedFiles.length === 0)),
    composerDisabled: !canCompose || !attachmentsReady,
    sending,
    stopAvailable: isFeatureConversation && (Boolean(conversation?.busy) || sending),
    stopping,
    onStop: () => void stopAgent(),
    autoFocus: true,
    textareaRef: composerRef,
    fileInputRef: fileInput,
    ariaLabel: 'Message agent',
    placeholder: conversation?.question
      ? 'Type your own answer…'
      : 'Ask anything. @ files, $ skills, / commands',
    maxLength: 12000,
  }
  const questionCard = conversation?.question ? (
    <div className='-m-[3px] max-h-[45vh] min-h-0 shrink-0 overflow-y-auto p-[3px]'>
      <AgentQuestionCard
        key={conversation.question.id}
        question={conversation.question}
        busy={questionBusy}
        error={questionError}
        onAnswer={(answer) => void answerQuestion(answer)}
        typedAnswerRef={typedAnswerRef}
        autoFocus
      />
    </div>
  ) : null
  const threadActions = {
    featureId: imageFeatureId,
    agentId: imageAgentId,
    onEditMessage: editMessage,
    onRetryMessage: (text: string, attachmentNames: string[]) =>
      void retryMessage(text, attachmentNames),
    onRegenerate: regenerate,
    onDeleteMessage: deleteMessage,
  }
  const threadBanners = (
    <>
      {conversation?.run.error ? (
        <p role='alert' className='text-sm text-destructive'>
          {conversation.run.error}
        </p>
      ) : null}
      {conversation?.historyError ? (
        <p role='alert' className='text-sm text-destructive'>
          History unavailable: {conversation.historyError}
        </p>
      ) : null}
      {conversation?.runtimeError ? (
        <p role='alert' className='text-sm text-destructive'>
          {conversation.runtimeError}
        </p>
      ) : null}
      {selected ? <FeaturePlanNotice featureId={selected.featureId} /> : null}
    </>
  )
  const conversationThread = (options: {
    compact: boolean
    className: string
    before?: ReactNode
  }): ReactNode => (
    <ConversationThread
      compact={options.compact}
      className={options.className}
      groups={conversationGroups}
      actions={threadActions}
      optimisticMessages={optimistic.messages}
      optimisticActions={{
        onRetry: retryOptimistic,
        onDelete: deleteOptimistic,
      }}
      activityWorking={{
        active: workingInActivity,
        startedAt: workingStartedAt,
      }}
      working={{
        active: Boolean(conversation?.busy) && !workingInActivity,
        startedAt: workingStartedAt,
      }}
      plan={featureTaskPlan}
      question={conversation?.question ?? null}
      approval={
        conversation?.approval
          ? {
              value: conversation.approval,
              busy: approvalBusy,
              error: approvalError,
              onRespond: (decision) => void respondToApproval(decision),
            }
          : null
      }
      scrollRef={messagesRef}
      onScroll={handleMessagesScroll}
      ariaLabel='Conversation messages'
      announce
      before={
        options.before ? (
          <>
            {options.before}
            {threadBanners}
          </>
        ) : (
          threadBanners
        )
      }
    />
  )
  if (!props.compact && !runs && error)
    return <ErrorState message={error} onRetry={() => void refresh()} />
  if (!props.compact && !runs) return <AgentCenterSkeleton />
  if (props.compact && selected)
    return (
      <>
        <div className='flex min-h-0 flex-1 flex-col gap-3'>
          {agentError || agentActionError ? (
            <div className='border-b border-border pb-2.5'>
              <p role='alert' className='text-xs text-destructive'>
                Agents unavailable: {agentError ?? agentActionError}
              </p>
            </div>
          ) : null}
          {agentModelSettingsError ? (
            <p role='alert' className='text-xs text-destructive'>
              Provider settings unavailable: {agentModelSettingsError}
            </p>
          ) : null}
          {agentModelSettings && enabledModels.length === 0 ? (
            <p className='text-xs text-muted-foreground'>
              No models are enabled.{' '}
              <a
                className='underline underline-offset-2'
                href='#/agent-center/settings/general'
              >
                Open provider settings
              </a>
              .
            </p>
          ) : null}
          {selected && selected.id === 'feature' && selectedAgentId ? (
            <MergeReviewPanel featureId={selected.featureId} agentId={selectedAgentId} />
          ) : null}
          {!conversation && conversationError ? (
            <p role='alert' className='text-sm text-destructive'>
              Unable to open the agent: {conversationError}
            </p>
          ) : !conversation ? (
            <ConversationSkeleton />
          ) : (
            <>
              {conversationThread({
                compact: true,
                className: 'min-h-0 flex-1 gap-4 overflow-x-hidden overflow-y-auto py-1',
                before:
                  props.initialMessage && !initialMessageSent.current ? (
                    <div className='ml-auto max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-xs'>
                      <span className='sr-only'>You: </span>
                      <p className='whitespace-pre-wrap break-words'>
                        {props.initialMessage.text || 'Attached files'}
                      </p>
                      {props.initialMessage.files.length ? (
                        <p className='mt-1 text-[11px] opacity-70'>
                          {props.initialMessage.files.map((file) => file.name).join(', ')}
                        </p>
                      ) : null}
                    </div>
                  ) : null,
              })}
              <div className='flex flex-col gap-2'>
                {!atBottom ? (
                  <div className='flex justify-center'>
                    <Button
                      type='button'
                      size='sm'
                      variant='outline'
                      className='rounded-full shadow-sm'
                      onClick={scrollToLatest}
                    >
                      Jump to latest
                    </Button>
                  </div>
                ) : null}
                {questionCard}
                <AgentComposer variant='compact' {...composerProps} />
              </div>
            </>
          )}
        </div>
        {deliveryToast}
        {sourceControlToast ? (
          <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
            <div
              role='status'
              aria-live='polite'
              className='pointer-events-auto flex max-w-[min(440px,calc(100vw-32px))] cursor-pointer items-start gap-2 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg'
              onClick={() => setSourceControlToast(null)}
            >
              {sourceControlToast.ok ? (
                <CircleCheckIcon
                  aria-hidden='true'
                  className='mt-0.5 size-3.5 shrink-0 text-success'
                />
              ) : (
                <CircleAlertIcon
                  aria-hidden='true'
                  className='mt-0.5 size-3.5 shrink-0 text-destructive'
                />
              )}
              <div className='flex min-w-0 flex-col gap-0.5'>
                <span className='whitespace-pre-line break-words'>
                  {sourceControlToast.text}
                </span>
                {sourceControlToast.preview ? (
                  <span
                    className='max-w-full truncate text-[11px] text-muted-foreground'
                    title={sourceControlToast.preview}
                  >
                    {sourceControlToast.preview}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        <SourceControlPanel
          open={sourceControlOpen}
          onOpenChange={setSourceControlOpen}
          basePath={sourceControlBasePath}
        />
        <Dialog
          open={agentDialogMode !== null}
          onOpenChange={(open) => {
            if (!open) setAgentDialogMode(null)
          }}
        >
          <DialogContent className='max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-md'>
            <DialogHeader>
              <DialogTitle>Agent details</DialogTitle>
              <DialogDescription>
                Copy the transcript or remove this agent. Rename it from its sidebar row.
              </DialogDescription>
              {selectedAgent?.worktreeBranch ? (
                <p className='text-xs text-muted-foreground'>
                  Worktree{' '}
                  <code className='rounded bg-muted px-1 py-0.5 text-[11px]'>
                    {selectedAgent.worktreeBranch}
                  </code>
                </p>
              ) : null}
            </DialogHeader>
            {agentFormError ? (
              <p role='alert' className='text-sm text-destructive'>
                {agentFormError}
              </p>
            ) : null}
            <DialogFooter className='sm:justify-between'>
              <div className='flex gap-2'>
                <Button
                  type='button'
                  variant='outline'
                  disabled={!conversation}
                  onClick={() => void copyTranscript()}
                >
                  Copy transcript
                </Button>
                <Button
                  type='button'
                  variant='destructive'
                  disabled={savingAgent}
                  onClick={() => {
                    setAgentDialogMode(null)
                    setAgentFormError(null)
                    setDeleteAgentOpen(true)
                  }}
                >
                  Delete agent
                </Button>
              </div>
              <Button
                variant='outline'
                disabled={savingAgent}
                onClick={() => setAgentDialogMode(null)}
              >
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <AlertDialog open={deleteAgentOpen} onOpenChange={setDeleteAgentOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Delete {selectedAgent?.name ?? 'this agent'}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This removes the agent and its chat history from Agent Center. Existing
                task-run history stays available.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {agentFormError ? (
              <p role='alert' className='text-sm text-destructive'>
                {agentFormError}
              </p>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={savingAgent}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={savingAgent}
                onClick={() => void removeAgent()}
              >
                {savingAgent ? 'Deleting…' : 'Delete agent'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    )
  if (!runs) return <AgentCenterSkeleton />
  return (
    <div className='flex flex-col gap-6'>
      {!props.compact ? (
        <header className='flex items-start justify-between gap-3'>
          <div>
            <h1 className='text-3xl font-medium'>Agents</h1>
            <p className='text-sm text-muted-foreground'>
              Feature agents and their conversations
            </p>
          </div>
          <Button asChild variant='outline' size='sm'>
            <a href='#/agent-center/settings/general'>Provider settings</a>
          </Button>
        </header>
      ) : null}
      {error ? <ErrorState message={error} onRetry={() => void refresh()} /> : null}
      {runs.length === 0 && !selected ? (
        <EmptyState
          title='Select a feature'
          body='Open Agents to choose a feature conversation.'
        />
      ) : (
        <div
          className={props.compact ? 'flex flex-col gap-4' : 'grid gap-4 lg:grid-cols-2'}
        >
          {!props.compact ? (
            <Section title='Runs'>
              {runs.length === 0 ? (
                <p className='text-sm text-muted-foreground'>No task runs yet.</p>
              ) : (
                <div className='flex flex-col gap-2'>
                  {runs.map((run) => (
                    <Button
                      key={run.id}
                      variant={selected?.id === run.id ? 'secondary' : 'outline'}
                      className='h-auto justify-between gap-3 py-3 text-left'
                      onClick={() => setSelected(run)}
                    >
                      <span className='flex flex-col'>
                        <span>
                          {run.featureTitle} · {run.taskId}
                        </span>
                        <span className='text-xs text-muted-foreground'>
                          {run.taskTitle} · {new Date(run.startedAt).toLocaleString()}
                        </span>
                      </span>
                      <StatusBadge status={run.status} />
                    </Button>
                  ))}
                </div>
              )}
            </Section>
          ) : null}
          <Section
            title={
              selected
                ? `${selected.featureTitle}${selected.taskId ? ` · ${selected.taskId}` : ''}`
                : 'Conversation'
            }
          >
            {!selected ? (
              <p className='text-sm text-muted-foreground'>
                Select a run to see its conversation.
              </p>
            ) : !conversation && conversationError ? (
              <p role='alert' className='text-sm text-destructive'>
                Unable to open the agent: {conversationError}
              </p>
            ) : !conversation ? (
              <ConversationSkeleton />
            ) : (
              <div className='flex flex-col gap-4'>
                {props.compact ? (
                  <div className='flex flex-col gap-1 text-xs text-muted-foreground'>
                    <span>
                      {conversation.historyError || conversation.runtimeError
                        ? 'Agent unavailable'
                        : conversation.approval
                          ? 'Waiting for approval'
                          : conversation.busy
                            ? 'Agent responding'
                            : 'Agent available'}
                    </span>
                    {conversation.run.taskId ? (
                      <span>
                        Task: {conversation.run.taskId} · {conversation.run.status}
                      </span>
                    ) : (
                      <span>No task run yet</span>
                    )}
                    <a
                      className='w-fit underline'
                      href={`#/features/${encodeURIComponent(selected.featureId)}/summary`}
                    >
                      Open feature
                    </a>
                  </div>
                ) : null}
                {selected.taskId ? (
                  <a
                    className='text-sm underline'
                    href={`#/features/${encodeURIComponent(selected.featureId)}/tasks?task=${encodeURIComponent(selected.taskId)}`}
                  >
                    Open task
                  </a>
                ) : null}
                {selected.taskId ? (
                  <div className='flex flex-wrap items-center gap-2'>
                    <StatusBadge status={conversation.run.status} />
                    <span className='text-xs text-muted-foreground'>
                      Started {new Date(conversation.run.startedAt).toLocaleString()}
                      {conversation.run.finishedAt
                        ? ` · Finished ${new Date(conversation.run.finishedAt).toLocaleString()}`
                        : ''}
                    </span>
                  </div>
                ) : null}
                {conversationThread({
                  compact: false,
                  className: 'max-h-96 overflow-auto',
                })}
                {!atBottom ? (
                  <div className='flex justify-center'>
                    <Button
                      type='button'
                      size='sm'
                      variant='outline'
                      className='rounded-full shadow-sm'
                      onClick={scrollToLatest}
                    >
                      Jump to latest
                    </Button>
                  </div>
                ) : null}
                {questionCard}
                <AgentComposer variant='full' {...composerProps} />
              </div>
            )}
          </Section>
        </div>
      )}
      {deliveryToast}
      {sourceControlToast ? (
        <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
          <div
            role='status'
            aria-live='polite'
            className='pointer-events-auto flex max-w-[min(440px,calc(100vw-32px))] cursor-pointer items-start gap-2 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg'
            onClick={() => setSourceControlToast(null)}
          >
            {sourceControlToast.ok ? (
              <CircleCheckIcon
                aria-hidden='true'
                className='mt-0.5 size-3.5 shrink-0 text-success'
              />
            ) : (
              <CircleAlertIcon
                aria-hidden='true'
                className='mt-0.5 size-3.5 shrink-0 text-destructive'
              />
            )}
            <div className='flex min-w-0 flex-col gap-0.5'>
              <span className='whitespace-pre-line break-words'>
                {sourceControlToast.text}
              </span>
              {sourceControlToast.preview ? (
                <span
                  className='max-w-full truncate text-[11px] text-muted-foreground'
                  title={sourceControlToast.preview}
                >
                  {sourceControlToast.preview}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <SourceControlPanel
        open={sourceControlOpen}
        onOpenChange={setSourceControlOpen}
        basePath={sourceControlBasePath}
      />
    </div>
  )
}
