import {
  attachmentLimitError,
  attachmentsFit,
} from '../../../../modules/conversations/core/chatAttachments/chatAttachments'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { phoneListColumn } from '../../../../app/shells/PhoneLayout/phoneInsets'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import {
  PinnedConversationSections,
  SettledConversations,
} from '../../../../modules/conversations/ui/ConversationSection/ConversationSection'
import { AgentComposer } from '../../../../modules/conversations/ui/AgentComposer/AgentComposer'
import { ConversationSearchInput } from '../../../../modules/conversations/ui/ConversationSearchInput/ConversationSearchInput'
import { handleSearchNavigation } from '../../../../utils/navigation/searchNavigation/searchNavigation'
import type { AgentSidebarModel } from '../useAgentSidebarModel/useAgentSidebarModel'

export function FeatureAgentList({ model }: { model: AgentSidebarModel }) {
  const {
    visibleAgents,
    search,
    setSearch,
    actionError,
    featureDraftError,
    creatingAgent,
    filteredAgents,
    activeAgents,
    renderAgentRow,
    completedAgents,
    showCompleted,
    setShowCompleted,
    newAgentMessage,
    updateNewAgentMessage,
    featureAttachments,
    addFeatureAttachments,
    setFeatureAttachments,
    setActionError,
    featureModelSettings,
    featureModelId,
    featureEffort,
    setFeatureModelId,
    setFeatureEffort,
    startFeatureChat,
    featureAttachmentsReady,
  } = model
  // On a phone the rail around the list scrolls, under the floating bars.
  const phone = usePhoneLayout()
  const listScroll = phoneListColumn(phone)
  return (
    <div
      className={cn('flex flex-col gap-3', phone ? 'shrink-0' : 'min-h-0 flex-1')}
      onKeyDown={handleSearchNavigation}
    >
      {visibleAgents.length > 0 ? (
        <ConversationSearchInput
          ariaLabel='Search agents in this feature'
          placeholder='Search agents or messages…'
          value={search}
          onChange={setSearch}
        />
      ) : null}
      {actionError || featureDraftError ? (
        <ErrorMessage size='sm' message={actionError || featureDraftError} />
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
          <div className={cn('flex flex-col gap-3', listScroll.list)}>
            <PinnedConversationSections
              items={activeAgents}
              isPinned={(agent) => Boolean(agent.pinnedAt)}
              label='Agents'
              renderItem={renderAgentRow}
            />
          </div>
          {completedAgents.length > 0 ? (
            <SettledConversations
              count={completedAgents.length}
              open={showCompleted}
              onToggle={() => setShowCompleted((open) => !open)}
              className='mt-1'
            >
              {completedAgents.map((agent) => renderAgentRow(agent))}
            </SettledConversations>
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
  )
}
