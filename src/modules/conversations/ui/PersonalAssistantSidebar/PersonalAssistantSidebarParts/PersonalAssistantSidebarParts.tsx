import { AgentConversationPane } from '../../AgentConversationPane/AgentConversationPane'
import { ConversationSearchInput } from '../../ConversationSearchInput/ConversationSearchInput'
import type { ComponentProps, Dispatch, ReactNode, SetStateAction } from 'react'
import { ArrowLeftIcon, PlusIcon } from 'lucide-react'
import { ConversationRow } from '../../ConversationRow/ConversationRow'
import { usePhoneShareImport } from '../../../../phoneAccess/ui/phoneShareImport/phoneShareImport'
import { agentConversationTimestamp } from '../../../lib/sidebarConversations/sidebarConversations'
import { NativeShareButton } from '../../../../../components/ui/NativeShareButton/NativeShareButton'
import { ErrorMessage } from '../../../../../components/ui/ErrorMessage/ErrorMessage'
import { PinnedConversationSections } from '../../ConversationSection/ConversationSection'
import { SettleConversationButton } from '../../SettleConversationButton/SettleConversationButton'
import {
  AgentTypeFilterMenu,
  SettledConversationList,
  type ConversationStatusFilter,
} from '../../../../../pages/AgentCenterPage/AgentSidebar/AgentTypeFilter/AgentTypeFilter'
import { ConversationActionsMenu } from '../../../../../pages/AgentCenterPage/AgentSidebar/ConversationActionsMenu/ConversationActionsMenu'
import { Button } from '../../../../../components/ui/button'
import { cn } from 'cn'
import type { ListedAgentConversation } from '../../../../../pages/AgentCenterPage/agentCenterTypes'
import { formatAgentRelative } from '../../../../../pages/AgentCenterPage/utils/agentCenterFormat'
import { isEmailConversationId } from '../../../../../schemas/email.schema'

export function AssistantConversationRow(props: {
  conversation: ListedAgentConversation
  settling: boolean
  canDelete: boolean
  onOpen: () => void
  onTogglePin: () => void
  onToggleSettled: () => void
  onDelete: () => void
}) {
  const { conversation } = props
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
      detail={conversation.typeName}
      meta={conversation.archivedAt ? <span>Settled</span> : undefined}
      error={conversation.workingSince ? null : conversation.lastError}
      pinned={Boolean(conversation.pinnedAt)}
      unread={Boolean(conversation.unread)}
      waiting={Boolean(conversation.queuedCount)}
      settled={Boolean(conversation.archivedAt)}
      settling={props.settling}
      onOpen={props.onOpen}
      onTogglePin={props.onTogglePin}
      onToggleSettled={
        // A conversation attached to an email stays with its thread; it is never settled.
        isEmailConversationId(conversation.id) && !conversation.archivedAt
          ? undefined
          : props.onToggleSettled
      }
      onDelete={conversation.archivedAt && props.canDelete ? props.onDelete : undefined}
    />
  )
}

export function SelectedConversationHeader(props: {
  conversation: ListedAgentConversation | null
  settling: boolean
  canDelete: boolean
  onBack: () => void
  onDelete: (conversation: ListedAgentConversation) => void
  onTogglePin: (conversation: ListedAgentConversation) => void
  onToggleSettled: (conversation: ListedAgentConversation, leave?: () => void) => void
}) {
  const selectedConversation = props.conversation
  return (
    <div className='flex shrink-0 items-center justify-between gap-2'>
      <Button
        type='button'
        variant='ghost'
        size='sm'
        className='-ml-2 h-auto min-w-0 max-w-full flex-1 shrink items-start justify-start gap-1.5 px-2 py-1 text-left'
        onClick={props.onBack}
        title={selectedConversation?.title ?? 'Personal Assistant'}
      >
        <ArrowLeftIcon aria-hidden='true' className='mt-0.5 size-4 shrink-0' />
        <span className='sr-only'>Back to agents: </span>
        <span className='flex min-w-0 flex-col items-start gap-0.5'>
          <span className='max-w-full truncate text-sm font-medium'>
            {selectedConversation?.title ?? 'Personal Assistant'}
          </span>
          {selectedConversation?.typeName && (
            <span className='max-w-full truncate text-xs font-normal text-muted-foreground'>
              {selectedConversation.typeName}
            </span>
          )}
        </span>
      </Button>
      <div className='flex shrink-0 items-center gap-1'>
        {typeof window !== 'undefined' ? (
          <NativeShareButton
            appearance='outline'
            label='Share conversation link'
            data={{ url: window.location.href }}
          />
        ) : null}
        {selectedConversation && (
          <>
            <ConversationActionsMenu
              canRename={false}
              canDelete={props.canDelete}
              onRename={() => undefined}
              onDelete={() => props.onDelete(selectedConversation)}
              pinned={Boolean(selectedConversation.pinnedAt)}
              onTogglePin={() => props.onTogglePin(selectedConversation)}
            />
            {/* An email conversation can't be settled; one settled earlier can still be un-settled. */}
            {(!isEmailConversationId(selectedConversation.id) ||
              Boolean(selectedConversation.archivedAt)) && (
              <SettleConversationButton
                settled={Boolean(selectedConversation.archivedAt)}
                settling={props.settling}
                onClick={() => {
                  // Settling returns to the list, as it does in the project rail.
                  props.onToggleSettled(
                    selectedConversation,
                    selectedConversation.archivedAt ? undefined : props.onBack,
                  )
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}

export function AssistantListHeader(props: {
  embedded: boolean
  creating: boolean
  status: ConversationStatusFilter
  hasSettled: boolean
  onStatusChange: (status: ConversationStatusFilter) => void
  onNew: () => void
}) {
  const { embedded, creating } = props
  return (
    <div className='flex shrink-0 items-center justify-between gap-2'>
      <h2 className='text-base font-medium tracking-tight'>Agents</h2>
      <div className='flex shrink-0 items-center gap-1'>
        <AgentTypeFilterMenu
          options={[]}
          active={null}
          onSelect={() => undefined}
          status={props.status}
          onStatusChange={props.onStatusChange}
          hasSettled={props.hasSettled}
        />
        <Button
          type='button'
          variant='outline'
          size='sm'
          className={cn('shrink-0 gap-1 px-2 text-xs', embedded ? 'h-9 px-3' : 'h-7')}
          onClick={props.onNew}
          disabled={creating}
        >
          <PlusIcon aria-hidden='true' className='size-3' />
          New Agent
        </Button>
      </div>
    </div>
  )
}

export function SharedContentCard(props: {
  shared: ReturnType<typeof usePhoneShareImport>
  creating: boolean
  onStart: () => void
  onDismiss: () => void
}) {
  const { shared, creating } = props
  if (!(shared.content || shared.error || shared.loading)) return null
  return (
    <div className='flex flex-col gap-2 rounded-xl border bg-card p-3'>
      <h3 className='text-sm font-medium'>Shared content</h3>
      {shared.loading ? (
        <p className='text-xs text-muted-foreground'>Loading shared content…</p>
      ) : null}
      {shared.error ? <ErrorMessage size='sm' message={shared.error} /> : null}
      {shared.content ? (
        <>
          <p className='line-clamp-4 whitespace-pre-wrap text-xs text-muted-foreground'>
            {shared.content.text}
          </p>
          {shared.content.files.map((file, index) => (
            <p key={`${file.name}-${index}`} className='truncate text-xs'>
              {file.name}
            </p>
          ))}
        </>
      ) : null}
      <div className='flex gap-2'>
        {shared.content ? (
          <Button size='sm' disabled={creating} onClick={props.onStart}>
            New agent with shared content
          </Button>
        ) : null}
        <Button size='sm' variant='ghost' disabled={creating} onClick={props.onDismiss}>
          Dismiss
        </Button>
      </div>
    </div>
  )
}

export function AssistantConversationList(props: {
  status: ConversationStatusFilter
  active: ListedAgentConversation[]
  settled: ListedAgentConversation[]
  search: string
  creating: boolean
  emptyTitle?: string
  emptyBody?: string
  className?: string
  setStatus: Dispatch<SetStateAction<ConversationStatusFilter>>
  setSearch: (search: string) => void
  onNew: () => void
  renderRow: (conversation: ListedAgentConversation) => ReactNode
}) {
  const { search, creating, renderRow } = props
  return (
    <div className={cn('flex flex-col gap-3 pr-0.5', props.className)}>
      {props.status === 'settled' ? (
        <SettledConversationList
          filter={{
            active: null,
            settled: props.settled,
            selectStatus: props.setStatus,
          }}
          search={search.trim()}
          renderRow={renderRow}
        />
      ) : props.active.length === 0 ? (
        search ? (
          <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
            <p className='text-sm text-muted-foreground'>
              No conversations match “{search}”.
            </p>
            <Button variant='outline' size='sm' onClick={() => props.setSearch('')}>
              Clear search
            </Button>
          </div>
        ) : (
          <div className='flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center'>
            <p className='text-sm text-muted-foreground'>
              {props.emptyTitle ?? 'No active conversations.'}
            </p>
            <p className='max-w-xs text-xs text-muted-foreground'>
              {props.emptyBody ?? 'Start one with New Agent.'}
            </p>
            <Button variant='outline' size='sm' onClick={props.onNew} disabled={creating}>
              <PlusIcon aria-hidden='true' />
              New Agent
            </Button>
          </div>
        )
      ) : (
        <PinnedConversationSections
          items={props.active}
          isPinned={(conversation) => Boolean(conversation.pinnedAt)}
          label='Conversations'
          renderItem={renderRow}
        />
      )}
    </div>
  )
}

/** The conversation list: header, search, shared content, errors and the rows. */
export function AssistantListView(props: {
  embedded: boolean
  creating: boolean
  status: ConversationStatusFilter
  hasSettled: boolean
  setStatus: Dispatch<SetStateAction<ConversationStatusFilter>>
  search: string
  setSearch: (search: string) => void
  shared: ReturnType<typeof usePhoneShareImport>
  actionError: string | null
  active: ListedAgentConversation[]
  settled: ListedAgentConversation[]
  emptyTitle?: string
  emptyBody?: string
  listClassName?: string
  onNew: () => void
  onDismissShared: () => void
  renderRow: (conversation: ListedAgentConversation) => ReactNode
}) {
  return (
    <>
      <AssistantListHeader
        embedded={props.embedded}
        creating={props.creating}
        status={props.status}
        hasSettled={props.hasSettled}
        onStatusChange={props.setStatus}
        onNew={props.onNew}
      />

      <ConversationSearchInput value={props.search} onChange={props.setSearch} />

      <SharedContentCard
        shared={props.shared}
        creating={props.creating}
        onStart={props.onNew}
        onDismiss={props.onDismissShared}
      />

      {props.actionError ? <ErrorMessage size='sm' message={props.actionError} /> : null}

      <AssistantConversationList
        status={props.status}
        active={props.active}
        settled={props.settled}
        search={props.search}
        creating={props.creating}
        emptyTitle={props.emptyTitle}
        emptyBody={props.emptyBody}
        className={props.listClassName}
        setStatus={props.setStatus}
        setSearch={props.setSearch}
        onNew={props.onNew}
        renderRow={props.renderRow}
      />
    </>
  )
}

/** The open conversation with its header actions. */
export function AssistantChatView(
  props: ComponentProps<typeof SelectedConversationHeader> & {
    conversationId: string
    onSettled: () => void
  },
) {
  const { conversationId, onSettled, ...header } = props
  return (
    <>
      <SelectedConversationHeader {...header} />
      <div className='flex min-h-0 flex-1 flex-col'>
        <AgentConversationPane
          key={conversationId}
          conversationId={conversationId}
          scope='global'
          autoFocus
          onSettled={onSettled}
        />
      </div>
    </>
  )
}
