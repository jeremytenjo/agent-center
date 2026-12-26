import { Suspense } from 'react'
import { phoneListColumn } from '../../../app/shells/PhoneLayout/phoneInsets'
import { usePhoneLayout } from '../../../utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import { ErrorState } from '../../../components/ui/Ui'
import { AgentConversationPane } from '../../../modules/conversations/ui/AgentConversationPane/AgentConversationPane'
import { AgentSidebarResizeHandle } from '../../../modules/conversations/ui/AgentSidebarResizeHandle/AgentSidebarResizeHandle'
import { DeleteConversationDialog } from '../../../modules/conversations/ui/DeleteConversationDialog/DeleteConversationDialog'
import { NewAgentPane } from './NewAgentPane/NewAgentPane'
import { FeatureListSkeleton } from '../AgentCenterSkeletons/AgentCenterSkeletons'
import { SettleToast } from '../SettleToast/SettleToast'
import { AgentConversationErrors } from './AgentConversationErrors/AgentConversationErrors'
import { AgentCenterPage } from './lazyAgentCenterPage/lazyAgentCenterPage'
import {
  useAgentSidebarModel,
  type AgentSidebarProps,
} from './useAgentSidebarModel/useAgentSidebarModel'
import { RenameConversationDialog } from './RenameConversationDialog/RenameConversationDialog'
import { DeleteAgentDialog } from './DeleteAgentDialog/DeleteAgentDialog'
import { ConfirmSettleDialog } from '../../../modules/conversations/ui/ConfirmSettleDialog/ConfirmSettleDialog'
import { ArchiveFeatureDialog } from './ArchiveFeatureDialog/ArchiveFeatureDialog'
import { ConversationList } from './ConversationList/ConversationList'
import { FeatureAgentList } from './FeatureAgentList/FeatureAgentList'
import { AgentSidebarHeader } from './AgentSidebarHeader/AgentSidebarHeader'

export type { AgentSidebarProps } from './useAgentSidebarModel/useAgentSidebarModel'

export { AgentConversationErrors } from './AgentConversationErrors/AgentConversationErrors'

export function AgentSidebar(props: AgentSidebarProps) {
  const model = useAgentSidebarModel(props)
  const {
    agentsData,
    features,
    agentConversations,
    error,
    sidebarWidth,
    startSidebarResize,
    resizeSidebarWithKeyboard,
    selectedFeature,
    selectedAgentId,
    pendingFeatureMessage,
    setPendingFeatureMessage,
    selectedConversationId,
    setNewAgentOpen,
    pendingDeleteConversation,
    setPendingDeleteConversation,
    deletingConversation,
    deleteError,
    settleToast,
    setSettleToast,
    pendingSettle,
    setPendingSettle,
    toggleSettled,
    load,
    currentFeature,
    closeConversation,
    startedConversation,
    deleteConversation,
    undoSettle,
    showNewAgent,
    railIsEmpty,
    pendingArchiveFeature,
    setPendingArchiveFeature,
  } = model
  const phone = usePhoneLayout()
  const listing =
    !showNewAgent &&
    !(selectedConversationId && !selectedFeature && !selectedAgentId) &&
    !(selectedAgentId && currentFeature) &&
    Boolean(features) &&
    !railIsEmpty
  // On a phone the rail's list scrolls whole, under the floating bars.
  const listScroll = phoneListColumn(phone && Boolean(props.docked) && listing)
  return (
    <aside
      id='agent-sidebar'
      aria-label='Agent conversations'
      data-phone-scroll-under={listScroll.column['data-phone-scroll-under']}
      className={cn(
        props.docked
          ? 'relative flex h-full min-h-0 shrink-0 flex-col gap-4 overflow-hidden bg-background p-4'
          : props.side === 'right'
            ? 'relative flex h-full min-h-0 shrink-0 flex-col gap-4 overflow-hidden border-l border-border bg-background p-4'
            : 'sticky top-0 z-10 flex h-screen shrink-0 flex-col gap-4 overflow-hidden border-r border-border bg-background p-4',
        listScroll.column.className,
      )}
      style={{ width: props.docked ? '100%' : sidebarWidth }}
    >
      <AgentSidebarHeader model={model} />
      {showNewAgent ? (
        <NewAgentPane
          autoFocus
          onStarted={startedConversation}
          onCreateFeature={props.onCreateFeature}
          onLeave={() => setNewAgentOpen(false)}
        />
      ) : selectedConversationId && !selectedFeature && !selectedAgentId ? (
        <AgentConversationPane
          key={selectedConversationId}
          conversationId={selectedConversationId}
          onBack={closeConversation}
        />
      ) : selectedAgentId && currentFeature ? (
        <Suspense fallback={<FeatureListSkeleton />}>
          <AgentCenterPage
            key={`${currentFeature.id}:${selectedAgentId}`}
            selectedFeature={currentFeature}
            selectionVersion={1}
            initialAgentId={selectedAgentId}
            compact
            initialMessage={pendingFeatureMessage}
            onInitialMessageSent={() => setPendingFeatureMessage(null)}
          />
        </Suspense>
      ) : error && !agentsData ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !features ? (
        <FeatureListSkeleton />
      ) : railIsEmpty ? (
        <NewAgentPane onStarted={startedConversation}>
          <AgentConversationErrors data={agentConversations} />
        </NewAgentPane>
      ) : currentFeature ? (
        <FeatureAgentList model={model} />
      ) : (
        <ConversationList model={model} />
      )}
      {!props.docked ? (
        <AgentSidebarResizeHandle
          side={props.side}
          width={sidebarWidth}
          onPointerDown={startSidebarResize}
          onKeyDown={resizeSidebarWithKeyboard}
        />
      ) : null}
      <DeleteAgentDialog model={model} />
      <RenameConversationDialog model={model} />
      <ArchiveFeatureDialog
        feature={pendingArchiveFeature}
        onClose={() => setPendingArchiveFeature(null)}
        onArchived={() => load()}
      />
      <DeleteConversationDialog
        open={Boolean(pendingDeleteConversation)}
        title={pendingDeleteConversation?.title}
        deleting={deletingConversation}
        error={deleteError}
        onCancel={() => setPendingDeleteConversation(null)}
        onConfirm={() => void deleteConversation()}
      />
      <ConfirmSettleDialog
        title={pendingSettle?.target.title ?? null}
        onCancel={() => setPendingSettle(null)}
        onConfirm={() => {
          if (pendingSettle) void toggleSettled({ ...pendingSettle, confirmed: true })
          setPendingSettle(null)
        }}
      />
      {settleToast ? (
        <SettleToast
          title={settleToast.target.title}
          onUndo={() => void undoSettle()}
          onDismiss={() => setSettleToast(null)}
        />
      ) : null}
    </aside>
  )
}
