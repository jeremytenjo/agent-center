import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import useSWR from 'swr'
import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'

import {
  type ConversationApproval,
  type ConversationQuestion,
  type ConversationItem,
} from '../../lib/useConversation/useConversation'
import {
  useOptimisticMessages,
  type OptimisticChatMessage,
} from '../../lib/useOptimisticMessages/useOptimisticMessages'
import { composerAttachmentHandlers } from '../../lib/composerAttachmentHandlers/composerAttachmentHandlers'
import { composerFocusEvent } from '../../lib/composerFocus/composerFocus'
import { conversationMessageItems } from '../../lib/conversationMessageItems/conversationMessageItems'
import { requestWorkspaceDiff } from '@agent-center/modules/sourceControl/lib/workspaceDiffRequest/workspaceDiffRequest'
import type { ComposerCommand } from '../ComposerInput/ComposerInput'
import { generalCommands } from './utils/generalCommands/generalCommands'
import {
  ConversationThread,
  agentPlanFromItems,
  groupConversationItems,
} from '../ConversationThread/ConversationThread'
import { AgentComposer } from '../AgentComposer/AgentComposer'
import { AgentQuestionCard } from '../AgentInteractionCards/AgentInteractionCards'
import { ConversationWaitingNotice } from './ConversationWaitingNotice/ConversationWaitingNotice'
import { ScrollToBottomButton } from '@agent-center/components/ui/ScrollToBottomButton/ScrollToBottomButton'
import { useStickToBottom } from '@agent-center/utils/lib/useStickToBottom/useStickToBottom'
import { ConversationLoadingSkeleton } from './ConversationLoadingSkeleton/ConversationLoadingSkeleton'
import type { AgentModelSettingsView } from '@agent-center/schemas/agentModel.schema'
import {
  type AgentConversation,
  type AgentConversationCta,
  MANAGER_AGENT_TYPE_ID,
} from '@agent-center/schemas/agentType.schema'
import { useAgentRequestAnswers } from './utils/useAgentRequestAnswers/useAgentRequestAnswers'
import { apiGet, apiPost, apiUrl } from '@agent-center/utils/api/api/api'
import { loadConversationAttachments } from './utils/loadConversationAttachments/loadConversationAttachments'
import { useConversationSourceControl } from './utils/useConversationSourceControl/useConversationSourceControl'
import { useConversationInspection } from './utils/useConversationInspection/useConversationInspection'
import { useConversationDraft } from './utils/useConversationDraft/useConversationDraft'
import { useConversationSendQueue } from './utils/useConversationSendQueue/useConversationSendQueue'
import { encodeAttachments } from '../../core/chatAttachments/chatAttachments'
import { withAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { useSetupProviderCta } from '@agent-center/modules/projectSetup/ui/useSetupProviderCta/useSetupProviderCta'
import { SetupConversationProgress } from '@agent-center/modules/projectSetup/ui/ProjectSetup/SetupConversationProgress/SetupConversationProgress'
import { InitiativeAuthorizationCard } from '@agent-center/modules/handoffs/ui/InitiativeAuthorizationCard/InitiativeAuthorizationCard'
import { aiProviderRequiredMessage } from '@agent-center/modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import { ConversationAlerts } from './ConversationAlerts/ConversationAlerts'
import { ConversationLoadError } from './ConversationLoadError/ConversationLoadError'
import { useConversationPending } from './utils/useConversationPending/useConversationPending'
import { useMarkConversationRead } from './utils/useMarkConversationRead/useMarkConversationRead'
import { useConversationModel } from './utils/useConversationModel/useConversationModel'
import { composerCommandPrompt } from './utils/composerCommandPrompt/composerCommandPrompt'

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

type ConversationInspection = {
  conversation: AgentConversation
  busy: boolean
  progress: string
  activities?: ConversationItem[]
  runtimeError: string | null
  ownershipUncertain?: boolean
  /** Why the server is holding this conversation's sent messages, if it is. */
  waitingReason?: string | null
  queuedCount?: number
  question?: ConversationQuestion | null
  approval?: ConversationApproval | null
  model: string
  runtime: string | null
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The conversation request failed.'

/**
 * One generic agent conversation: the type it was started from, the stored
 * prompt snapshot, and the composer that changes model, effort, stop, and send.
 */
export function AgentConversationPane(props: AgentConversationPaneProps) {
  const scoped = (path: string): string =>
    props.scope === 'global'
      ? `${path}${path.includes('?') ? '&' : '?'}scope=global`
      : path
  /** A path under this conversation's API route, such as `/messages`. */
  const conversationPath = (suffix = ''): string =>
    scoped(
      `/api/agent-conversations/${encodeURIComponent(props.conversationId)}${suffix}`,
    )
  const [pendingSince, setPendingSince] = useState<string | null>(null)
  const inspection = useConversationInspection<ConversationInspection>({
    path: conversationPath(),
    pending: pendingSince !== null,
  })
  const requests = useAgentRequestAnswers({
    conversationId: props.conversationId,
    questionId: inspection.data?.question?.id,
    approvalId: inspection.data?.approval?.id,
    refresh: () => inspection.mutate(),
  })
  const modelSettings = useSWR<AgentModelSettingsView>(
    scoped('/api/agent-models'),
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
  )
  const conversation = inspection.data?.conversation
  const canChangeModel = useHostCapability('conversations.model')
  const isProjectSetup =
    conversation?.title === 'Project setup' &&
    (conversation.typeId === 'setup-assistant' || conversation.typeId === 'task')
  const setupCta = useSetupProviderCta({
    conversationId: props.conversationId,
    isSetupConversation: isProjectSetup,
  })
  const busy = Boolean(inspection.data?.busy)
  const composerDraft = useConversationDraft({ conversationId: props.conversationId })
  const draft = composerDraft.text
  const { attachments, setAttachments, attachmentsReady } = composerDraft
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [stopping, setStopping] = useState(false)
  const typedAnswerRef = useRef<((text: string) => boolean) | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const sourceControl = useConversationSourceControl({ onError: setActionError })
  const model = useConversationModel({
    conversation,
    settings: modelSettings.data,
    modelPath: conversationPath('/model'),
    refresh: () => inspection.mutate(),
    onError: setActionError,
  })
  const attachmentHandlers = composerAttachmentHandlers({
    attachments,
    setAttachments,
    onError: setActionError,
  }).handlers
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const queuePaused = useRef(false)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const modelTriggerRef = useRef<HTMLButtonElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const optimistic = useOptimisticMessages({
    recorded: (conversation?.messages ?? [])
      .filter((message) => message.role === 'user')
      .map((message) => ({
        text: message.text,
        attachments: (message.attachments ?? []).map((file) => file.name),
      })),
    storeKey: `${props.scope ?? 'project'}:${props.conversationId}`,
  })
  const inFlight = optimistic.messages.find((message) => !message.failed)
  const plan = useMemo(
    () => agentPlanFromItems({ items: inspection.data?.activities ?? [] }).plan,
    [inspection.data?.activities],
  )
  const groups = useMemo(
    () =>
      groupConversationItems([
        ...conversationMessageItems({
          messages: conversation?.messages ?? [],
          isProjectSetup,
        }).items.filter((item) => !hiddenIds.includes(item.id)),
        ...(inspection.data?.activities ?? []),
      ]),
    [conversation?.messages, inspection.data?.activities, isProjectSetup, hiddenIds],
  )
  const attachmentsFor = useCallback(
    (item: ConversationItem) => {
      const message = (conversation?.messages ?? []).find(
        (candidate) => candidate.id === item.id,
      )
      return (message?.attachments ?? []).map((file) => ({
        id: file.id,
        name: file.name,
        src: apiUrl(
          conversationPath(`/attachments/${encodeURIComponent(file.id)}?preview=1`),
        ),
      }))
    },
    [conversation?.messages, props.conversationId],
  )
  useMarkConversationRead({
    loaded: Boolean(conversation),
    unread: conversation?.unread,
    busy,
    conversationId: props.conversationId,
    inboxPath: conversationPath('/inbox'),
    refresh: () => inspection.mutate(),
    onSettled: props.onSettled,
  })

  useEffect(() => {
    const focus = (): void => composerRef.current?.focus()
    window.addEventListener(composerFocusEvent, focus)
    return () => window.removeEventListener(composerFocusEvent, focus)
  }, [])

  const messageCount = conversation?.messages.length ?? 0
  const scroll = useStickToBottom({
    contentDeps: [messageCount, optimistic.messages.length, busy, pendingSince],
    resetKey: props.conversationId,
  })

  const pending = useConversationPending({
    pendingSince,
    setPendingSince,
    busy,
    messages: conversation?.messages,
  })

  const send = async (override?: { text: string; files: File[] }): Promise<boolean> => {
    const text = (override?.text ?? draft).trim()
    const files = override?.files ?? attachments
    if ((!text && !files.length) || sendingRef.current || busy) return false
    sendingRef.current = true
    scroll.follow()
    pending.begin()
    const optimisticId = optimistic.append({ text, files })
    if (!override) {
      composerDraft.clear()
    }
    setSending(true)
    setActionError(null)
    try {
      const encoded = await encodeAttachments({ files })
      await apiPost({
        path: conversationPath('/messages'),
        body: { message: text, attachments: encoded.attachments },
      })
      await inspection.mutate()
      return true
    } catch (error) {
      // The failed bubble shows the reason with Retry; a second alert repeats it.
      optimistic.markFailed(optimisticId, messageOf(error))
      queuePaused.current = true
      pending.clear()
      return false
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const queue = useConversationSendQueue({
    conversationId: props.conversationId,
    loadedId: conversation?.id,
    busy,
    sending,
    paused: queuePaused,
    send,
  })

  const canSend =
    Boolean(conversation) && !busy && !sending && !inspection.data?.ownershipUncertain
  useImperativeHandle(props.ref, () => ({
    sendMessage: async (message) => {
      if (!canSend) return false
      return send({ text: message, files: [] })
    },
  }))
  useEffect(() => {
    props.onSendAvailabilityChange?.(canSend)
    return () => props.onSendAvailabilityChange?.(false)
  }, [canSend, props.onSendAvailabilityChange])

  const submitMessage = (): void => {
    // While a question or setup step is open, typed text it can answer goes there.
    if (draft.trim() && typedAnswerRef.current?.(draft.trim()) === true) {
      composerDraft.clearText()
      return
    }
    if (!busy && !sending) {
      queuePaused.current = false
      void send()
      return
    }
    if (!queue.ready || (!draft.trim() && !attachments.length)) return
    queue.enqueue({ text: draft.trim(), files: attachments })
    composerDraft.clear()
  }

  const loadAttachments = async (ids: string[]): Promise<File[]> =>
    (
      await loadConversationAttachments({
        conversationId: props.conversationId,
        messages: conversation?.messages ?? [],
        ids,
        ...(props.scope ? { scope: props.scope } : {}),
      })
    ).files
  const editMessage = async (text: string, ids: string[] = []): Promise<void> => {
    try {
      const files = await loadAttachments(ids)
      composerDraft.write(text)
      setAttachments(files)
      setActionError(null)
    } catch (error) {
      setActionError(messageOf(error))
    }
  }
  const retryMessage = async (text: string, ids: string[] = []): Promise<void> => {
    try {
      await send({ text, files: await loadAttachments(ids) })
    } catch (error) {
      setActionError(messageOf(error))
    }
  }
  const regenerate = (): void => {
    const last = conversation?.messages
      .filter((message) => message.role === 'user')
      .at(-1)
    if (last) void retryMessage(last.text, last.attachments?.map((file) => file.id) ?? [])
  }
  const retryOptimistic = (message: OptimisticChatMessage): void => {
    optimistic.remove(message.id)
    void send({ text: message.text, files: message.files ?? [] })
  }

  const openProjectSettings = (): void => {
    window.location.hash = withAgentCenterParams('#/agent-center/settings/general')
  }

  const handleCta = (cta: AgentConversationCta): void => {
    if (cta.action === 'settings:general') {
      openProjectSettings()
      return
    }
    setupCta.onCta(cta)
  }

  const runCommand = (command: ComposerCommand): void => {
    if (command === 'model') modelTriggerRef.current?.click()
    else if (command === 'attach') fileInputRef.current?.click()
    else if (command === 'source-control') sourceControl.panel.open()
    else if (command === 'settings') {
      openProjectSettings()
    } else if (command === 'clear') {
      composerDraft.clear()
    } else {
      const text = composerCommandPrompt({ command }).prompt
      if (text) composerDraft.write(text)
    }
  }
  const stop = async (): Promise<void> => {
    queuePaused.current = true
    pending.clear()
    setStopping(true)
    setActionError(null)
    try {
      await apiPost({
        path: conversationPath('/stop'),
        body: {},
      })
      await inspection.mutate()
    } catch (error) {
      setActionError(messageOf(error))
    } finally {
      setStopping(false)
    }
  }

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

  const lastError = conversation.lastError ?? null
  // A recorded error already reads as a message in the thread; do not repeat it.
  const lastErrorRecorded = lastError
    ? conversation.messages.some(
        (message) =>
          message.role === 'error' && message.text.slice(0, 4_000) === lastError,
      )
    : false
  const progress = inspection.data?.progress ?? ''
  const runtimeError = inspection.data?.runtimeError ?? null
  const showRuntimeError =
    runtimeError && !(isProjectSetup && runtimeError === aiProviderRequiredMessage)
  const workingSince = conversation.workingSince

  return (
    <div className='flex min-h-0 flex-1 flex-col gap-3'>
      <ConversationAlerts
        lastError={lastError && !lastErrorRecorded ? lastError : null}
        runtimeError={showRuntimeError ? runtimeError : null}
        onOpenSettings={openProjectSettings}
        errors={[queue.error, composerDraft.storageError, actionError]}
      />

      <div className='relative flex min-h-0 flex-1 flex-col'>
        <ConversationThread
          compact
          className='min-h-0 flex-1 gap-4 overflow-y-auto px-1 pb-2'
          groups={groups}
          actions={{
            onOpenChanges: (path) => {
              if (path && requestWorkspaceDiff(path)) return
              sourceControl.panel.open(path)
            },
            attachments: attachmentsFor,
            onEditMessage: (text, ids) => void editMessage(text, ids),
            onRetryMessage: (text, ids) => void retryMessage(text, ids),
            onRegenerate: regenerate,
            onDeleteMessage: (id) => setHiddenIds((current) => [...current, id]),
            onCta: props.onCta ?? handleCta,
          }}
          optimisticMessages={optimistic.messages}
          optimisticActions={{
            onRetry: retryOptimistic,
            onDelete: (id) => optimistic.remove(id),
            // Resending now would drop the message (busy) or run it twice (the
            // server already holds it for the shared checkout).
            resendBlockedReason: inspection.data?.waitingReason
              ? 'Already waiting to send'
              : busy || sending
                ? 'Wait for the current reply to finish'
                : null,
          }}
          working={{
            // A message the server is holding for the shared checkout shows the
            // waiting notice instead of a working state.
            active:
              busy ||
              (!inspection.data?.waitingReason &&
                (pendingSince !== null || Boolean(inFlight))),
            startedAt: workingSince ?? pendingSince ?? inFlight?.createdAt ?? null,
            progress,
          }}
          plan={plan}
          question={inspection.data?.question ?? null}
          approval={
            inspection.data?.approval
              ? {
                  value: inspection.data.approval,
                  busy: requests.approval.busy,
                  error: requests.approval.error,
                  onRespond: requests.approval.respond,
                }
              : null
          }
          scrollRef={scroll.ref}
          onScroll={scroll.onScroll}
        />
        <ScrollToBottomButton
          visible={!scroll.atBottom}
          onClick={scroll.scrollToLatest}
        />
      </div>

      {sourceControl.panelElement}
      {isProjectSetup && !inspection.data?.question ? (
        <SetupConversationProgress
          conversationId={props.conversationId}
          canSend={canSend}
          onStart={(message) => void send({ text: message, files: [] })}
          onProviderConnected={setupCta.connected}
          typedAnswerRef={typedAnswerRef}
        />
      ) : null}
      {inspection.data?.question ? (
        <div className='-m-[3px] max-h-[45%] min-h-0 shrink-0 overflow-y-auto p-[3px]'>
          <AgentQuestionCard
            key={inspection.data.question.id}
            question={inspection.data.question}
            busy={requests.question.busy}
            error={requests.question.error}
            onAnswer={requests.question.answer}
            typedAnswerRef={typedAnswerRef}
            autoFocus
          />
        </div>
      ) : null}
      {conversation?.typeId === MANAGER_AGENT_TYPE_ID && conversation.typeBuiltIn ? (
        <InitiativeAuthorizationCard managerConversationId={conversation.id} />
      ) : null}
      {!busy && inspection.data?.waitingReason ? (
        <ConversationWaitingNotice
          reason={inspection.data.waitingReason}
          count={inspection.data.queuedCount ?? 1}
        />
      ) : null}
      <div className='shrink-0' hidden={setupCta.waiting}>
        <AgentComposer
          variant='compact'
          value={draft}
          onChange={composerDraft.write}
          onCommand={runCommand}
          attachments={attachments}
          availableCommands={generalCommands}
          onAddAttachments={attachmentHandlers.onAddAttachments}
          onRemoveAttachment={attachmentHandlers.onRemoveAttachment}
          onReplaceAttachment={attachmentHandlers.onReplaceAttachment}
          model={
            modelSettings.data
              ? {
                  settings: modelSettings.data,
                  modelId: model.modelId,
                  effort: model.effort,
                  disabled: busy || !canChangeModel,
                  triggerRef: modelTriggerRef,
                  onChange: (nextModelId) => void model.change({ modelId: nextModelId }),
                  onEffortChange: (nextEffort) =>
                    void model.change({ effort: nextEffort }),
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
          fileInputRef={fileInputRef}
          onSend={submitMessage}
          sendDisabled={
            !(inspection.data?.question && draft.trim()) &&
            (!queue.ready ||
              !attachmentsReady ||
              (!draft.trim() && attachments.length === 0) ||
              Boolean(inspection.data?.ownershipUncertain))
          }
          composerDisabled={sending || !attachmentsReady}
          sending={sending}
          stopAvailable={busy}
          stopping={stopping}
          onStop={() => void stop()}
          autoFocus={!setupCta.waiting && props.autoFocus !== false}
          textareaRef={composerRef}
          ariaLabel='Message this agent'
          placeholder={
            inspection.data?.question
              ? 'Type your own answer…'
              : 'Ask anything. @ files, $ skills, /commands'
          }
          maxLength={12000}
        />
      </div>
      {setupCta.dialog}
    </div>
  )
}
