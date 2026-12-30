import { useState } from 'react'
import { ProviderSettingsLink } from '../ProviderSettingsLink/ProviderSettingsLink'
import { ConversationActionsMenu } from '../ConversationActionsMenu/ConversationActionsMenu'
import { capitalizeName } from '../../../../utils/lib/formatName/formatName'
import {
  ArrowLeftIcon,
  CheckIcon,
  LoaderIcon,
  MoreHorizontalIcon,
  PlusIcon,
} from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { formatStatusLabel } from '../../../../components/ui/Ui'
import { SettleConversationButton } from '../../../../modules/conversations/ui/SettleConversationButton/SettleConversationButton'
import { NewAgentHeader } from '../NewAgentPane/NewAgentPane'
import { AgentTypeFilterMenu } from '../AgentTypeFilter/AgentTypeFilter'
import { ScheduledAgentsButton } from '../ScheduledAgentsButton/ScheduledAgentsButton'
import { NotificationPopover } from '../../../../app/shells/NotificationPopover/NotificationPopover'
import { writeAgentCenterParams } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { cn } from 'cn'
import { featureStatusDot } from '../../utils/agentCenterFormat'
import { SCHEDULED_AGENT_TYPE_ID } from '../../../../modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import { useScheduledJob } from '../../../../modules/scheduledAgents/lib/useScheduledAgent/useScheduledAgent'
import { DeleteScheduledJobDialog } from '../../../../modules/scheduledAgents/ui/DeleteScheduledJobDialog/DeleteScheduledJobDialog'
import type { AgentSidebarModel } from '../useAgentSidebarModel/useAgentSidebarModel'

export function AgentSidebarHeader({ model }: { model: AgentSidebarModel }) {
  return (
    <div className='relative flex min-w-0 items-start justify-between gap-2'>
      <SidebarHeaderTitle model={model} />
      <div className='flex shrink-0 items-center gap-1'>
        {!model.selectedFeature && !model.selectedAgentId ? (
          <RailHeaderActions model={model} />
        ) : null}
        {model.selectedFeature && !model.selectedAgentId ? (
          <FeatureHeaderActions model={model} selectedFeature={model.selectedFeature} />
        ) : null}
        {model.selectedAgentId ? (
          <AgentHeaderActions model={model} selectedAgentId={model.selectedAgentId} />
        ) : null}
      </div>
    </div>
  )
}

/** The rail heading, or a back button to the level above what is open. */
function SidebarHeaderTitle({ model }: { model: AgentSidebarModel }) {
  const {
    showNewAgent,
    setNewAgentOpen,
    selectedAgentId,
    setSelectedAgentId,
    setUrlAgentId,
    setSearch,
    selectedFeature,
    selectedAgentName,
    setSelectedFeature,
    setUrlFeatureId,
    currentFeature,
    selectedConversationId,
    closeConversation,
    selectedConversation,
    props,
  } = model
  return showNewAgent ? (
    <NewAgentHeader onBack={() => setNewAgentOpen(false)} />
  ) : selectedAgentId ? (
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
        <span className='max-w-full truncate leading-tight'>{selectedAgentName}</span>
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
      <ProviderSettingsLink />
    </div>
  )
}

function RailHeaderActions({ model }: { model: AgentSidebarModel }) {
  const {
    showNewAgent,
    selectedConversationId,
    selectedConversation,
    props,
    showNotificationBell,
    openNotification,
    canRenameConversations,
    canDeleteConversations,
    setConversationName,
    setConversationNameError,
    setRenamingConversation,
    setDeleteError,
    setPendingDeleteConversation,
    settling,
    settleSelectedConversation,
    railIsEmpty,
    typeFilter,
    openNewAgent,
    conversationInbox,
  } = model
  const scheduledJob = useScheduledJob({
    conversationId: selectedConversationId ?? null,
    scheduled: selectedConversation?.typeId === SCHEDULED_AGENT_TYPE_ID,
  })
  // Kept while the dialog is open: the job is gone once deleting it succeeds or half-fails.
  const [pendingJob, setPendingJob] = useState<string | null>(null)
  return (
    <>
      <DeleteScheduledJobDialog
        agentId={pendingJob}
        open={pendingJob !== null}
        onClose={() => setPendingJob(null)}
        onConfirm={() => scheduledJob.deleteJob(pendingJob ?? '')}
      />
      {showNotificationBell ? (
        <NotificationPopover scope={{ kind: 'global' }} onOpen={openNotification} />
      ) : null}
      {selectedConversationId ? (
        <>
          <ConversationActionsMenu
            canRename={canRenameConversations}
            canDelete={canDeleteConversations}
            pinned={Boolean(selectedConversation?.pinnedAt)}
            onTogglePin={() =>
              void conversationInbox(
                selectedConversationId,
                selectedConversation?.pinnedAt ? 'unpin' : 'pin',
              )
            }
            chatView={props.chatView?.enabled}
            onToggleChatView={props.chatView?.toggle}
            onDeleteScheduledJob={
              scheduledJob.agentId ? () => setPendingJob(scheduledJob.agentId) : undefined
            }
            onRename={() => {
              setConversationName(selectedConversation?.title ?? '')
              setConversationNameError(null)
              setRenamingConversation(true)
            }}
            onDelete={() => {
              setDeleteError(null)
              setPendingDeleteConversation({
                id: selectedConversationId,
                title: selectedConversation?.title,
              })
            }}
          />
          <SettleConversationButton
            settled={Boolean(selectedConversation?.archivedAt)}
            settling={Boolean(
              selectedConversationId &&
              settling.has(`conversation:${selectedConversationId}`),
            )}
            onClick={() => void settleSelectedConversation()}
          />
        </>
      ) : railIsEmpty || showNewAgent ? null : (
        <>
          {typeFilter.hasScheduled ? (
            <ScheduledAgentsButton
              pressed={typeFilter.active?.id === SCHEDULED_AGENT_TYPE_ID}
              onToggle={() =>
                typeFilter.select(
                  typeFilter.active?.id === SCHEDULED_AGENT_TYPE_ID
                    ? null
                    : SCHEDULED_AGENT_TYPE_ID,
                )
              }
              count={typeFilter.scheduledCount}
              unreadCount={typeFilter.scheduledUnreadCount}
            />
          ) : null}
          <AgentTypeFilterMenu
            options={typeFilter.options}
            active={typeFilter.active}
            onSelect={typeFilter.select}
            status={typeFilter.status}
            onStatusChange={typeFilter.selectStatus}
            hasSettled={typeFilter.hasSettled}
          />
          <Button
            type='button'
            size='sm'
            variant='outline'
            className={cn(
              'shrink-0 gap-1 px-2 text-xs',
              props.docked ? 'h-9 px-3' : 'h-7',
            )}
            onClick={openNewAgent}
          >
            <PlusIcon aria-hidden='true' className='size-3' />
            New Agent
          </Button>
        </>
      )}
    </>
  )
}

function FeatureHeaderActions({
  model,
  selectedFeature,
}: {
  model: AgentSidebarModel
  selectedFeature: NonNullable<AgentSidebarModel['selectedFeature']>
}) {
  const {
    props,
    showNotificationBell,
    openNotification,
    canManageFeatureAgents,
    createAgent,
    creatingAgent,
  } = model
  return (
    <>
      {showNotificationBell ? (
        <NotificationPopover
          scope={{ kind: 'feature', featureId: selectedFeature.id }}
          onOpen={openNotification}
        />
      ) : null}
      {canManageFeatureAgents ? (
        <Button
          type='button'
          size='sm'
          variant='outline'
          className={cn('shrink-0 gap-1 px-2 text-xs', props.docked ? 'h-9 px-3' : 'h-7')}
          onClick={() => void createAgent()}
          disabled={creatingAgent}
        >
          <PlusIcon aria-hidden='true' className='size-3' />
          {creatingAgent ? 'Creating…' : 'New agent'}
        </Button>
      ) : null}
    </>
  )
}

function AgentHeaderActions({
  model,
  selectedAgentId,
}: {
  model: AgentSidebarModel
  selectedAgentId: string
}) {
  const {
    showNotificationBell,
    openNotification,
    activeFeatureId,
    selectedAgent,
    selectedAgentSettling,
    completeSelectedAgent,
  } = model
  return (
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
        aria-label={selectedAgent?.archivedAt ? 'Un-settle agent' : 'Settle agent'}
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
  )
}
