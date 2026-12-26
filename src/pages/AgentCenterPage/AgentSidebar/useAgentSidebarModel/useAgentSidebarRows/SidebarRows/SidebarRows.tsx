import { capitalizeName } from '../../../../../../utils/lib/formatName/formatName'
import { ConversationRow } from '../../../../../../modules/conversations/ui/ConversationRow/ConversationRow'
import { noAiProviderLabel } from '../../../../../../modules/providers/lib/useConnectedModelLabel/useConnectedModelLabel'
import { ArchiveIcon, ChevronRightIcon, GitBranchIcon } from 'lucide-react'
import { PinStateIcon } from '../../../../../../components/ui/PinStateIcon'
import { formatStatusLabel } from '../../../../../../components/ui/Ui'
import {
  agentConversationTimestamp,
  featureConversationTimestamp,
} from '../../../../../../modules/conversations/lib/sidebarConversations/sidebarConversations'
import { clearAgentDraft } from '../../../../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { cn } from 'cn'
import {
  type ListedAgentConversation,
  type ListedFeature,
} from '../../../../agentCenterTypes'
import {
  featureStatusDot,
  formatAgentRelative,
} from '../../../../utils/agentCenterFormat'
import type { useAgentSidebarActions } from '../../useAgentSidebarActions/useAgentSidebarActions'

export type SidebarRowsInput = ReturnType<typeof useAgentSidebarActions>
export type SidebarAgent = SidebarRowsInput['visibleAgents'][number]

export const statusLabel = {
  working: 'Working',
  failed: 'Failed',
  finished: 'Finished',
  idle: 'Ready',
} as const

export function SidebarAgentRow(props: {
  model: SidebarRowsInput
  feature: NonNullable<SidebarRowsInput['currentFeature']>
  agent: SidebarAgent
}) {
  const {
    messageMatches,
    drafts,
    settling,
    openAgent,
    inboxAction,
    toggleSettled,
    setDraftsVersion,
    canDeleteConversations,
    setDeleteError,
    setPendingDelete,
  } = props.model
  const { agent } = props
  const currentFeature = props.feature
  const key = `${currentFeature.id}:${agent.id}`
  return (
    <ConversationRow
      title={agent.name}
      openLabel={`${agent.name}, ${statusLabel[agent.status]}${agent.unread ? ', unread' : ''}`}
      status={agent.status}
      timestamp={formatAgentRelative(agent.lastActivityAt)}
      detail={
        agent.goal ? (agent.goal !== agent.name ? agent.goal : null) : 'No goal set'
      }
      meta={
        agent.worktreeBranch || agent.archivedAt ? (
          <>
            {agent.worktreeBranch ? (
              <span
                className='flex min-w-0 items-center gap-1'
                title={agent.worktreeBranch}
              >
                <GitBranchIcon aria-hidden='true' className='size-3 shrink-0' />
                <span className='truncate'>{agent.worktreeBranch}</span>
              </span>
            ) : null}
            {agent.worktreeBranch && agent.archivedAt ? (
              <span aria-hidden='true'>·</span>
            ) : null}
            {agent.archivedAt ? <span>Settled</span> : null}
          </>
        ) : undefined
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
          running: agent.status === 'working',
        })
      }
      onDiscardDraft={() => {
        clearAgentDraft(currentFeature.id, agent.id)
        setDraftsVersion((version) => version + 1)
      }}
      onDelete={
        agent.archivedAt && canDeleteConversations
          ? () => {
              setDeleteError(null)
              setPendingDelete(agent)
            }
          : undefined
      }
    />
  )
}

export function SidebarConversationRow(props: {
  model: SidebarRowsInput
  conversation: ListedAgentConversation
}) {
  const {
    messageMatches,
    drafts,
    settling,
    toggleSettled,
    setDraftsVersion,
    canDeleteConversations,
    setDeleteError,
    connectedModel,
    openConversation,
    conversationInbox,
    setPendingDeleteConversation,
  } = props.model
  const { conversation } = props
  const key = `conversation:${conversation.id}`
  const status = conversation.workingSince
    ? 'working'
    : conversation.lastError
      ? 'failed'
      : 'idle'
  return (
    <ConversationRow
      title={conversation.title ?? 'Untitled conversation'}
      status={status}
      timestamp={formatAgentRelative(agentConversationTimestamp(conversation))}
      detail={(() => {
        const running = connectedModel(conversation.modelId, conversation.effort)
        return running
          ? capitalizeName(conversation.typeName)
          : `${capitalizeName(conversation.typeName)} · ${noAiProviderLabel}`
      })()}
      meta={conversation.archivedAt ? <span>Settled</span> : undefined}
      error={conversation.workingSince ? null : conversation.lastError}
      messageMatch={messageMatches.get(key)}
      draft={drafts.get(key)}
      pinned={Boolean(conversation.pinnedAt)}
      unread={Boolean(conversation.unread)}
      waiting={Boolean(conversation.queuedCount)}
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
          running: status === 'working',
        })
      }
      onDiscardDraft={() => {
        clearAgentDraft('conversation', conversation.id)
        setDraftsVersion((version) => version + 1)
      }}
      onDelete={
        conversation.archivedAt && canDeleteConversations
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

export function SidebarFeatureRow(props: {
  model: SidebarRowsInput
  feature: ListedFeature
  canArchive: boolean
  onArchive: (feature: ListedFeature) => void
}) {
  const { openFeature, pinFeature } = props.model
  const { feature } = props
  return (
    <li key={feature.id}>
      <div
        className={cn(
          'group flex items-stretch rounded-xl border border-border/70 bg-card/40 transition-colors hover:border-border hover:bg-muted/50',
        )}
      >
        <button
          data-search-result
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
          {props.canArchive ? (
            <button
              type='button'
              aria-label='Archive feature'
              title='Archive feature'
              className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
              onClick={() => props.onArchive(feature)}
            >
              <ArchiveIcon aria-hidden='true' className='size-3' />
            </button>
          ) : null}
        </div>
      </div>
    </li>
  )
}
