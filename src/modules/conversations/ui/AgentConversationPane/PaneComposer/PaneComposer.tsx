import { composerAttachmentHandlers } from '../../../lib/composerAttachmentHandlers/composerAttachmentHandlers'
import type { ComposerCommand } from '../../ComposerInput/ComposerInput'
import { generalCommands } from '../utils/generalCommands/generalCommands'
import { AgentComposer } from '../../AgentComposer/AgentComposer'
import type { AgentModelSettingsView } from '../../../../../schemas/agentModel.schema'
import { useConversationSourceControl } from '../utils/useConversationSourceControl/useConversationSourceControl'
import { useConversationDraft } from '../utils/useConversationDraft/useConversationDraft'
import { useConversationModel } from '../utils/useConversationModel/useConversationModel'
import type { MutableRefObject } from 'react'
import type { useConversationSending } from '../utils/useConversationSending/useConversationSending'

/** The compact composer with model, attachments, queue, source control and stop. */
export function PaneComposer(props: {
  composerDraft: ReturnType<typeof useConversationDraft>
  onAttachmentError: (error: string | null) => void
  modelSettings?: AgentModelSettingsView
  model: ReturnType<typeof useConversationModel>
  modelDisabled: boolean
  busy: boolean
  sendState: ReturnType<typeof useConversationSending>
  sourceControl: ReturnType<typeof useConversationSourceControl>
  modelTriggerRef: MutableRefObject<HTMLButtonElement | null>
  fileInputRef: MutableRefObject<HTMLInputElement | null>
  composerRef: MutableRefObject<HTMLTextAreaElement | null>
  hasQuestion: boolean
  ownershipUncertain: boolean
  autoFocus: boolean
  onCommand: (command: ComposerCommand) => void
}) {
  const { composerDraft, model, busy, sourceControl } = props
  const { queue, submitMessage, sending, stopping, stop } = props.sendState
  const draft = composerDraft.text
  const { attachments, attachmentsReady } = composerDraft
  const attachmentHandlers = composerAttachmentHandlers({
    attachments,
    setAttachments: composerDraft.setAttachments,
    onError: props.onAttachmentError,
  }).handlers
  return (
    <AgentComposer
      variant='compact'
      value={draft}
      onChange={composerDraft.write}
      onCommand={props.onCommand}
      attachments={attachments}
      availableCommands={generalCommands}
      onAddAttachments={attachmentHandlers.onAddAttachments}
      onRemoveAttachment={attachmentHandlers.onRemoveAttachment}
      onReplaceAttachment={attachmentHandlers.onReplaceAttachment}
      model={
        props.modelSettings
          ? {
              settings: props.modelSettings,
              modelId: model.modelId,
              effort: model.effort,
              disabled: props.modelDisabled,
              triggerRef: props.modelTriggerRef,
              onChange: (nextModelId) => void model.change({ modelId: nextModelId }),
              onEffortChange: (nextEffort) => void model.change({ effort: nextEffort }),
            }
          : null
      }
      queued={queue.composer}
      sourceControl={{
        visible: sourceControl.available,
        busy: sourceControl.busy,
        changedFiles: sourceControl.status.data?.changedFiles,
        onOpen: () => sourceControl.panel.open(),
        onRefresh: () => void sourceControl.status.mutate(),
        onGeneratePush: () => void sourceControl.generatePush(),
      }}
      fileInputRef={props.fileInputRef}
      onSend={submitMessage}
      sendDisabled={
        !(props.hasQuestion && draft.trim()) &&
        (!queue.ready ||
          !attachmentsReady ||
          (!draft.trim() && attachments.length === 0) ||
          props.ownershipUncertain)
      }
      composerDisabled={sending || !attachmentsReady}
      sending={sending}
      stopAvailable={busy}
      stopping={stopping}
      onStop={() => void stop()}
      autoFocus={props.autoFocus}
      textareaRef={props.composerRef}
      ariaLabel='Message this agent'
      placeholder={
        props.hasQuestion
          ? 'Type your own answer…'
          : 'Ask anything. @ files, $ skills, /commands'
      }
      maxLength={12000}
    />
  )
}
