import { useEffect, useState } from 'react'
import { AgentSidebarResizeHandle } from '../AgentSidebarResizeHandle/AgentSidebarResizeHandle'
import { handleSearchNavigation } from '../../../../utils/navigation/searchNavigation/searchNavigation'
import { usePhoneShareImport } from '../../../phoneAccess/ui/phoneShareImport/phoneShareImport'
import { gatewayScope } from '../../../../utils/host/host/gatewayScope'
import { DeleteConversationDialog } from '../DeleteConversationDialog/DeleteConversationDialog'
import { ConfirmSettleDialog } from '../ConfirmSettleDialog/ConfirmSettleDialog'
import { SettleToast } from '../../../../pages/AgentCenterPage/SettleToast/SettleToast'
import { type ConversationStatusFilter } from '../../../../pages/AgentCenterPage/AgentSidebar/AgentTypeFilter/AgentTypeFilter'
import { cn } from 'cn'
import { phoneListColumn } from '../../../../app/shells/PhoneLayout/phoneInsets'
import type { ListedAgentConversation } from '../../../../pages/AgentCenterPage/agentCenterTypes'
import { useAgentSidebarWidth } from '../../../../pages/AgentCenterPage/useAgentSidebarWidth/useAgentSidebarWidth'
import { useHostCapability } from '../../../../utils/host/host/hostCapabilities'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import {
  filterAssistantConversations,
  useDeleteConversation,
  useNewAssistantChat,
  usePersonalAssistantConversations,
  useSettleToast,
} from './usePersonalAssistantSidebar/usePersonalAssistantSidebar'
import {
  AssistantChatView,
  AssistantConversationRow,
  AssistantListView,
} from './PersonalAssistantSidebarParts/PersonalAssistantSidebarParts'

/**
 * Standardized Personal Assistant sidebar matching the project `Agents` rail:
 * `Agents` header with `+ New Agent`, search, `ConversationRow` cards, a
 * collapsible `Settled` drawer, resizable width, and `AgentConversationPane`.
 */
export function PersonalAssistantSidebar(props: {
  conversationId?: string
  onSelectConversation?: (conversationId: string) => void
  onClearConversation?: () => void
  emptyTitle?: string
  emptyBody?: string
  embedded?: boolean
}) {
  const phoneLayout = usePhoneLayout()
  const phonePersonal = Boolean(props.embedded && gatewayScope()?.kind === 'personal')
  const shared = usePhoneShareImport({ enabled: phonePersonal })
  const { sidebarWidth, startSidebarResize, resizeSidebarWithKeyboard } =
    useAgentSidebarWidth({ side: 'left' })

  const { mutate, settling, allConversations, actionError, setActionError, inboxAction } =
    usePersonalAssistantConversations()

  const [selectedId, setSelectedId] = useState<string | null>(
    props.conversationId ?? null,
  )
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<ConversationStatusFilter>('active')
  const canDelete = useHostCapability('conversations.delete')

  useEffect(() => {
    if (props.conversationId) setSelectedId(props.conversationId)
  }, [props.conversationId])

  const { activeConversations, settledConversations, hasSettled, shownStatus } =
    filterAssistantConversations({ all: allConversations, search, status })
  const selectedConversation =
    allConversations.find((item) => item.id === selectedId) ?? null

  const backToList = (): void => {
    setSelectedId(null)
    props.onClearConversation?.()
  }

  const select = (conversationId: string): void => {
    setSelectedId(conversationId)
    props.onSelectConversation?.(conversationId)
  }
  const settle = useSettleToast({
    inboxAction,
    reopen: select,
  })
  const { toggleSettled } = settle

  const openChat = (conversation: ListedAgentConversation): void => {
    select(conversation.id)
    if (conversation.unread) void inboxAction(conversation.id, 'read')
  }

  const { creating, startNewChat, dismissShared } = useNewAssistantChat({
    phonePersonal,
    shared,
    refresh: mutate,
    setActionError,
    onCreated: select,
  })
  const { pendingDelete, setPendingDelete, confirmDelete } = useDeleteConversation({
    selectedId,
    onDeletedSelected: backToList,
    refresh: mutate,
    setActionError,
  })
  const togglePin = (conversation: ListedAgentConversation) =>
    void inboxAction(conversation.id, conversation.pinnedAt ? 'unpin' : 'pin')

  const renderRow = (conversation: ListedAgentConversation) => (
    <AssistantConversationRow
      key={conversation.id}
      conversation={conversation}
      settling={settling.has(conversation.id)}
      canDelete={canDelete}
      onOpen={() => openChat(conversation)}
      onTogglePin={() => togglePin(conversation)}
      onToggleSettled={() => toggleSettled(conversation)}
      onDelete={() => setPendingDelete(conversation)}
    />
  )

  const embedded = props.embedded === true
  const Container = embedded ? 'div' : 'aside'
  // On a phone the whole list column scrolls under the floating bars.
  const listScroll = phoneListColumn(embedded && phoneLayout && !selectedId)

  return (
    <Container
      onKeyDown={handleSearchNavigation}
      aria-label={embedded ? undefined : 'Agents'}
      style={embedded ? undefined : { width: `${sidebarWidth}px` }}
      data-phone-scroll-under={listScroll.column['data-phone-scroll-under']}
      className={cn(
        embedded
          ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-3 bg-background px-4 py-3'
          : 'relative flex h-full min-h-0 shrink-0 flex-col gap-3 border-r border-border/70 bg-background px-4 py-4',
        listScroll.column.className,
      )}
    >
      {selectedId ? (
        <AssistantChatView
          conversationId={selectedId}
          conversation={selectedConversation}
          settling={selectedConversation ? settling.has(selectedConversation.id) : false}
          canDelete={canDelete}
          onBack={backToList}
          onDelete={setPendingDelete}
          onTogglePin={togglePin}
          onToggleSettled={toggleSettled}
          onSettled={() => void mutate()}
        />
      ) : (
        <>
          <AssistantListView
            embedded={embedded}
            creating={creating}
            status={shownStatus}
            hasSettled={hasSettled}
            setStatus={setStatus}
            search={search}
            setSearch={setSearch}
            shared={shared}
            actionError={actionError}
            active={activeConversations}
            settled={settledConversations}
            emptyTitle={props.emptyTitle}
            emptyBody={props.emptyBody}
            listClassName={listScroll.list}
            onNew={() => void startNewChat()}
            onDismissShared={dismissShared}
            renderRow={renderRow}
          />
        </>
      )}

      {embedded ? null : (
        <AgentSidebarResizeHandle
          side='left'
          width={sidebarWidth}
          onPointerDown={startSidebarResize}
          onKeyDown={resizeSidebarWithKeyboard}
        />
      )}

      <AssistantSettlePrompts settle={settle} />
      <DeleteConversationDialog
        open={pendingDelete !== null}
        title={pendingDelete?.title}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
    </Container>
  )
}

/** The undo toast after a settle, and the confirmation before settling a working chat. */
function AssistantSettlePrompts(props: { settle: ReturnType<typeof useSettleToast> }) {
  const { settleToast, setSettleToast, undoSettle, pendingSettle } = props.settle
  return (
    <>
      {settleToast ? (
        <SettleToast
          title={settleToast.title}
          onUndo={() => void undoSettle()}
          onDismiss={() => setSettleToast(null)}
        />
      ) : null}
      <ConfirmSettleDialog
        title={
          pendingSettle
            ? (pendingSettle.conversation.title ?? 'Untitled conversation')
            : null
        }
        onCancel={() => props.settle.setPendingSettle(null)}
        onConfirm={props.settle.confirmSettle}
      />
    </>
  )
}
