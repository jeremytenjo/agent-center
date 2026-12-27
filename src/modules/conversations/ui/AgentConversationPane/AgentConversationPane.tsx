import { useRef, useState, type Ref } from 'react'
import { requestWorkspaceDiff } from '../../../sourceControl/lib/workspaceDiffRequest/workspaceDiffRequest'
import { useStickToBottom } from '../../../../utils/lib/useStickToBottom/useStickToBottom'
import { ConversationLoadingSkeleton } from './ConversationLoadingSkeleton/ConversationLoadingSkeleton'
import { type AgentConversationCta } from '../../../../schemas/agentType.schema'
import { useConversationSourceControl } from './utils/useConversationSourceControl/useConversationSourceControl'
import { ConversationAlerts } from './ConversationAlerts/ConversationAlerts'
import { ConversationLoadError } from './ConversationLoadError/ConversationLoadError'
import { useConversationPending } from './utils/useConversationPending/useConversationPending'
import { useMarkConversationRead } from './utils/useMarkConversationRead/useMarkConversationRead'
import { useConversationModel } from './utils/useConversationModel/useConversationModel'
import { useConversationThreadItems } from './utils/useConversationThreadItems/useConversationThreadItems'
import {
  messageOf,
  useConversationSending,
} from './utils/useConversationSending/useConversationSending'
import { usePaneConversation } from './utils/usePaneConversation/usePaneConversation'
import {
  paneCommands,
  paneErrors,
  useComposerFocusEvent,
} from './utils/paneCommands/paneCommands'
import { PaneThread } from './PaneThread/PaneThread'
import { PaneComposer } from './PaneComposer/PaneComposer'
import { PaneBottomCards } from './AgentConversationPaneParts/AgentConversationPaneParts'
import { PaneScheduleStrip } from './PaneScheduleStrip/PaneScheduleStrip'

export type AgentConversationPaneProps = {
  conversationId: string
  scope?: 'project' | 'global'
  onBack?: () => void
  autoFocus?: boolean
  onSettled?: () => void
  onSendAvailabilityChange?: (available: boolean) => void
  onCta?: (cta: AgentConversationCta) => void
  ref?: Ref<AgentConversationPaneHandle>
}

export type AgentConversationPaneHandle = {
  sendMessage: (message: string) => Promise<boolean>
}

/**
 * One generic agent conversation: the type it was started from, the stored
 * prompt snapshot, and the composer that changes model, effort, stop, and send.
 */
export function AgentConversationPane(props: AgentConversationPaneProps) {
  const pane = usePaneConversation({
    conversationId: props.conversationId,
    scope: props.scope,
  })
  const { conversationPath, inspection, conversation, isProjectSetup, setupCta } = pane
  const { busy, composerDraft, pendingSince } = pane
  const typedAnswerRef = useRef<((text: string) => boolean) | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const sourceControl = useConversationSourceControl({ onError: setActionError })
  const model = useConversationModel({
    conversation,
    settings: pane.modelSettings.data,
    modelPath: conversationPath('/model'),
    refresh: () => inspection.mutate(),
    onError: setActionError,
  })
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const modelTriggerRef = useRef<HTMLButtonElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const thread = useConversationThreadItems({ pane, hiddenIds })
  useMarkConversationRead({
    loaded: Boolean(conversation),
    unread: conversation?.unread,
    busy,
    conversationId: props.conversationId,
    inboxPath: conversationPath('/inbox'),
    refresh: () => inspection.mutate(),
    onSettled: props.onSettled,
  })

  useComposerFocusEvent({ composerRef })

  const scroll = useStickToBottom({
    contentDeps: [
      conversation?.messages.length ?? 0,
      thread.optimistic.messages.length,
      busy,
      pendingSince,
    ],
    resetKey: props.conversationId,
  })

  const pending = useConversationPending({
    pendingSince,
    setPendingSince: pane.setPendingSince,
    busy,
    messages: conversation?.messages,
  })

  const sendState = useConversationSending({
    pane,
    scroll,
    pending,
    optimistic: thread.optimistic,
    setActionError,
    typedAnswerRef,
    ref: props.ref,
    onSendAvailabilityChange: props.onSendAvailabilityChange,
  })

  const { openProjectSettings, handleCta, runCommand } = paneCommands({
    modelTriggerRef,
    fileInputRef,
    openSourceControl: () => sourceControl.panel.open(),
    composerDraft,
    onSetupCta: setupCta.onCta,
  })

  if (inspection.error && !conversation) {
    return (
      <ConversationLoadError
        message={messageOf(inspection.error)}
        onRetry={() => void inspection.mutate()}
        onBack={props.onBack}
      />
    )
  }

  if (!conversation) return <ConversationLoadingSkeleton />

  const { lastError, runtimeError } = paneErrors({
    conversation,
    runtimeError: inspection.data?.runtimeError ?? null,
    isProjectSetup,
  })

  return (
    <div className='flex min-h-0 flex-1 flex-col gap-3'>
      <ConversationAlerts
        lastError={lastError}
        runtimeError={runtimeError}
        onOpenSettings={openProjectSettings}
        errors={[sendState.queue.error, composerDraft.storageError, actionError]}
      />
      {props.scope === 'global' ? null : (
        <PaneScheduleStrip conversation={conversation} />
      )}

      <div className='relative flex min-h-0 flex-1 flex-col'>
        <PaneThread
          thread={thread}
          sendState={sendState}
          data={inspection.data}
          busy={busy}
          pendingSince={pendingSince}
          workingSince={conversation.workingSince}
          requests={pane.requests}
          scroll={scroll}
          onOpenChanges={(path) => {
            if (path && requestWorkspaceDiff(path)) return
            sourceControl.panel.open(path)
          }}
          onDeleteMessage={(id) => setHiddenIds((current) => [...current, id])}
          onCta={props.onCta ?? handleCta}
        />
      </div>

      {sourceControl.panelElement}
      <PaneBottomCards
        conversation={conversation}
        isProjectSetup={isProjectSetup}
        canSend={sendState.canSend}
        busy={busy}
        question={inspection.data?.question}
        waitingReason={inspection.data?.waitingReason}
        waitingOnConversationId={inspection.data?.waitingOnConversationId}
        queuedCount={inspection.data?.queuedCount}
        continuingQueued={sendState.continuing}
        onContinueQueued={() => void sendState.continueQueued()}
        requests={pane.requests}
        typedAnswerRef={typedAnswerRef}
        onStart={(message) => void sendState.send({ text: message, files: [] })}
        onProviderConnected={setupCta.connected}
      />
      <div className='shrink-0' hidden={setupCta.waiting}>
        <PaneComposer
          composerDraft={composerDraft}
          onAttachmentError={setActionError}
          modelSettings={pane.modelSettings.data}
          model={model}
          modelDisabled={busy || !pane.canChangeModel}
          busy={busy}
          sendState={sendState}
          sourceControl={sourceControl}
          modelTriggerRef={modelTriggerRef}
          fileInputRef={fileInputRef}
          composerRef={composerRef}
          hasQuestion={Boolean(inspection.data?.question)}
          ownershipUncertain={Boolean(inspection.data?.ownershipUncertain)}
          autoFocus={!setupCta.waiting && props.autoFocus !== false}
          onCommand={runCommand}
        />
      </div>
      {setupCta.dialog}
    </div>
  )
}
