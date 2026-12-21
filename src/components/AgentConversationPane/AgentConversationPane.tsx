import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { Ref } from 'react'
import useSWR from 'swr'
import { ArrowLeftIcon } from 'lucide-react'
import { useHostCapability } from '../../lib/host/hostCapabilities'

import type {
  ConversationApproval,
  ConversationQuestion,
  ConversationItem,
} from '../../hooks/useConversation'
import { SourceControlPanel } from '../SourceControl/SourceControlPanel'
import { requestWorkspaceDiff } from '../../lib/workspaceDiffRequest/workspaceDiffRequest'
import type { ComposerCommand } from '../ComposerInput/ComposerInput'
import { generalCommands } from './utils/generalCommands/generalCommands'
import {
  ConversationThread,
  agentPlanFromItems,
  groupConversationItems,
} from '../ConversationThread/ConversationThread'
import { AgentComposer, type ComposerQueuedMessage } from '../AgentComposer/AgentComposer'
import { AgentQuestionCard } from '../AgentInteractionCards/AgentInteractionCards'
import {
  conversationQueueKey,
  useConversationQueue,
} from '../../hooks/useConversationQueue/useConversationQueue'
import {
  useOptimisticMessages,
  type OptimisticChatMessage,
} from '../../hooks/useOptimisticMessages/useOptimisticMessages'
import { EmptyState, ErrorState } from '../ui/Ui'
import { Button } from '../ui/button'
import { ConversationWaitingNotice } from './ConversationWaitingNotice/ConversationWaitingNotice'
import { ScrollToBottomButton } from '../ScrollToBottomButton/ScrollToBottomButton'
import { useStickToBottom } from '../../hooks/useStickToBottom/useStickToBottom'
import { ConversationLoadingSkeleton } from './ConversationLoadingSkeleton/ConversationLoadingSkeleton'
import type { AgentModelSettingsView } from '../../schemas/agentModel.schema'
import type {
  AgentConversation,
  AgentConversationCta,
} from '../../schemas/agentType.schema'
import { useAgentRequestAnswers } from './utils/useAgentRequestAnswers/useAgentRequestAnswers'
import { apiGet, apiPost, apiUrl } from '../../utils/api'
import { nextEffortFor } from './utils/conversationEffort/conversationEffort'
import { loadConversationAttachments } from './utils/loadConversationAttachments/loadConversationAttachments'
import { useConversationSourceControl } from './utils/useConversationSourceControl/useConversationSourceControl'
import {
  agentDraftKey,
  readAgentDraft,
  writeAgentDraft,
  clearAgentDraft,
} from '../../lib/agentDrafts'
import { useDraftAttachments } from '../../hooks/useDraftAttachments/useDraftAttachments'
import {
  attachmentLimitError,
  attachmentsFit,
  encodeAttachments,
} from '../../lib/chatAttachments/chatAttachments'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { composerFocusEvent } from '../../lib/composerFocus/composerFocus'
import { useSetupProviderCta } from '../../hooks/useSetupProviderCta/useSetupProviderCta'
import { SetupConversationProgress } from '../ProjectSetup/SetupConversationProgress/SetupConversationProgress'
import { conversationMessageItems } from '../../lib/conversationMessageItems/conversationMessageItems'
import { InitiativeAuthorizationCard } from '../InitiativeAuthorizationCard/InitiativeAuthorizationCard'
import { MANAGER_AGENT_TYPE_ID } from '../../schemas/agentType.schema'
import { aiProviderRequiredMessage } from '../../lib/projectSetup/providerSetupSteps'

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
  const inspection = useSWR<ConversationInspection>(
    scoped(`/api/agent-conversations/${encodeURIComponent(props.conversationId)}`),
    (path: string) => apiGet<ConversationInspection>({ path }),
    { refreshInterval: 1500, revalidateOnFocus: true, shouldRetryOnError: false },
  )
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
  const onSettled = useRef(props.onSettled)
  onSettled.current = props.onSettled
  const [draft, setDraft] = useState(() =>
    readAgentDraft('conversation', props.conversationId),
  )
  const {
    attachments,
    setAttachments,
    ready: attachmentsReady,
    error: draftStorageError,
  } = useDraftAttachments({
    draftKey: agentDraftKey('conversation', props.conversationId),
  })
  const [modelId, setModelId] = useState('')
  const [effort, setEffort] = useState('')
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [pendingSince, setPendingSince] = useState<string | null>(null)
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [stopping, setStopping] = useState(false)
  const typedAnswerRef = useRef<((text: string) => boolean) | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const sourceControl = useConversationSourceControl({ onError: setActionError })
  const [hiddenIds, setHiddenIds] = useState<string[]>([])
  const [queueOpen, setQueueOpen] = useState(true)
  const queuePaused = useRef(false)
  const {
    messages: queuedMessages,
    setMessages: setQueuedMessages,
    ready: queueReady,
    error: queueError,
  } = useConversationQueue({
    queueKey: conversationQueueKey({ conversationId: props.conversationId }).key,
  })
  const composerRef = useRef<HTMLTextAreaElement | null>(null)
  const modelTriggerRef = useRef<HTMLButtonElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!conversation) return
    setModelId(conversation.modelId)
    setEffort(conversation.effort)
  }, [conversation?.id, conversation?.modelId, conversation?.effort])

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
          scoped(
            `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/attachments/${encodeURIComponent(file.id)}?preview=1`,
          ),
        ),
      }))
    },
    [conversation?.messages, props.conversationId],
  )
  // Mark the conversation read while it is actually on screen, including the
  // reply that arrives after the user opened it.
  const wasBusy = useRef(false)
  useEffect(() => {
    if (!conversation) return
    const busy = Boolean(inspection.data?.busy)
    const finishedWhileOpen = wasBusy.current && !busy
    wasBusy.current = busy
    if (finishedWhileOpen) onSettled.current?.()
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (!conversation.unread && !finishedWhileOpen) return
    void apiPost({
      path: scoped(
        `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/inbox`,
      ),
      body: { action: 'read' },
    })
      .then(() => inspection.mutate())
      .catch(() => undefined)
  }, [conversation?.unread, inspection.data?.busy, props.conversationId])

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

  // The server reports `busy` only after the run starts. Show the work state as
  // soon as the user sends so the gap never looks like a dropped message.
  const beginPending = (): void => {
    setPendingSince(new Date().toISOString())
    if (pendingTimer.current) clearTimeout(pendingTimer.current)
    pendingTimer.current = setTimeout(() => setPendingSince(null), 30_000)
  }
  const clearPending = (): void => {
    if (pendingTimer.current) clearTimeout(pendingTimer.current)
    pendingTimer.current = null
    setPendingSince(null)
  }
  useEffect(() => {
    if (!busy) return
    clearPending()
  }, [busy])
  useEffect(() => {
    if (!pendingSince) return
    const last = conversation?.messages.at(-1)
    if (!last || last.role === 'user') return
    if (last.createdAt >= pendingSince) clearPending()
  }, [conversation?.messages, pendingSince])
  useEffect(
    () => () => {
      if (pendingTimer.current) clearTimeout(pendingTimer.current)
    },
    [],
  )

  const send = async (override?: { text: string; files: File[] }): Promise<boolean> => {
    const text = (override?.text ?? draft).trim()
    const files = override?.files ?? attachments
    if ((!text && !files.length) || sendingRef.current || busy) return false
    sendingRef.current = true
    scroll.follow()
    beginPending()
    const optimisticId = optimistic.append({ text, files })
    if (!override) {
      setDraft('')
      clearAgentDraft('conversation', props.conversationId)
      setAttachments([])
    }
    setSending(true)
    setActionError(null)
    try {
      const encoded = await encodeAttachments({ files })
      await apiPost({
        path: scoped(
          `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/messages`,
        ),
        body: { message: text, attachments: encoded.attachments },
      })
      await inspection.mutate()
      return true
    } catch (error) {
      // The failed bubble shows the reason with Retry; a second alert repeats it.
      optimistic.markFailed(optimisticId, messageOf(error))
      queuePaused.current = true
      clearPending()
      return false
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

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
      setDraft('')
      clearAgentDraft('conversation', props.conversationId)
      return
    }
    if (!busy && !sending) {
      queuePaused.current = false
      void send()
      return
    }
    if (!queueReady || (!draft.trim() && !attachments.length)) return
    setQueuedMessages((current) => [
      ...current,
      {
        id: `queued-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        text: draft.trim(),
        files: attachments,
      },
    ])
    setDraft('')
    clearAgentDraft('conversation', props.conversationId)
    setAttachments([])
    setQueueOpen(true)
    queuePaused.current = false
  }
  // A queued message leaves the queue as it is sent; a send that fails puts it back.
  const sendQueued = async (message: ComposerQueuedMessage): Promise<void> => {
    setQueuedMessages((current) => current.filter((item) => item.id !== message.id))
    if (!(await send({ text: message.text, files: message.files })))
      setQueuedMessages((current) => [message, ...current])
  }
  useEffect(() => {
    if (
      !queueReady ||
      !conversation ||
      busy ||
      sending ||
      queuePaused.current ||
      queuedMessages.length === 0
    )
      return
    void sendQueued(queuedMessages[0])
  }, [queueReady, busy, sending, conversation?.id, queuedMessages.length])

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
      setDraft(text)
      writeAgentDraft('conversation', props.conversationId, text)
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
      setDraft('')
      clearAgentDraft('conversation', props.conversationId)
      setAttachments([])
    } else {
      const text =
        command === 'review'
          ? 'Review the current changes. Report correctness issues, risks, missing tests, and concrete fixes.'
          : command === 'plan'
            ? 'Break this work into a step-by-step implementation plan with file-level changes, risks, and verification steps.'
            : command === 'summarize'
              ? 'Summarize the current state: what is done, open decisions, blockers, and the next actions.'
              : ''
      if (text) {
        setDraft(text)
        writeAgentDraft('conversation', props.conversationId, text)
      }
    }
  }
  const stop = async (): Promise<void> => {
    queuePaused.current = true
    clearPending()
    setStopping(true)
    setActionError(null)
    try {
      await apiPost({
        path: scoped(
          `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/stop`,
        ),
        body: {},
      })
      await inspection.mutate()
    } catch (error) {
      setActionError(messageOf(error))
    } finally {
      setStopping(false)
    }
  }

  const changeSettings = async (next: {
    modelId?: string
    effort?: string
  }): Promise<void> => {
    if (!conversation) return
    const previousModelId = modelId
    const previousEffort = effort
    const requestedModelId = next.modelId ?? modelId
    const requestedEffort = next.modelId
      ? nextEffortFor({
          settings: modelSettings.data,
          modelId: requestedModelId,
          current: effort,
        })
      : (next.effort ?? effort)
    setModelId(requestedModelId)
    setEffort(requestedEffort)
    setActionError(null)
    try {
      await apiPost({
        path: scoped(
          `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/model`,
        ),
        body: { modelId: requestedModelId, effort: requestedEffort },
      })
      await inspection.mutate()
    } catch (error) {
      setModelId(previousModelId)
      setEffort(previousEffort)
      setActionError(messageOf(error))
    }
  }

  if (inspection.error && !conversation) {
    return (
      <div className='flex min-h-0 flex-1 flex-col gap-3'>
        {props.onBack ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='w-fit px-1.5'
            onClick={props.onBack}
          >
            <ArrowLeftIcon aria-hidden='true' data-icon='inline-start' />
            Agent conversations
          </Button>
        ) : null}
        {/not found|no longer exists|could not be found|does not exist/i.test(
          messageOf(inspection.error),
        ) ? (
          <EmptyState
            title='Conversation not found'
            body='This agent conversation is no longer available. Start a new one from an agent type.'
          />
        ) : (
          <ErrorState
            message={messageOf(inspection.error)}
            onRetry={() => void inspection.mutate()}
          />
        )}
      </div>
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
      {lastError && !lastErrorRecorded ? (
        <p
          role='alert'
          className='shrink-0 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive'
        >
          {lastError}
        </p>
      ) : null}
      {showRuntimeError ? (
        <div
          role='alert'
          className='flex shrink-0 flex-col items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive'
        >
          <p>{runtimeError}</p>
          <Button type='button' size='sm' variant='outline' onClick={openProjectSettings}>
            Open model settings
          </Button>
        </div>
      ) : null}
      {queueError ? (
        <p role='alert' className='shrink-0 text-xs text-destructive'>
          {queueError}
        </p>
      ) : null}
      {draftStorageError ? (
        <p role='alert' className='shrink-0 text-xs text-destructive'>
          {draftStorageError}
        </p>
      ) : null}
      {actionError ? (
        <p role='alert' className='shrink-0 text-xs text-destructive'>
          {actionError}
        </p>
      ) : null}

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

      <SourceControlPanel {...sourceControl.panel.props} />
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
          onChange={(value) => {
            setDraft(value)
            writeAgentDraft('conversation', props.conversationId, value)
          }}
          onCommand={runCommand}
          attachments={attachments}
          availableCommands={generalCommands}
          onAddAttachments={(files) => {
            if (!attachmentsFit({ files: [...attachments, ...files] })) {
              setActionError(attachmentLimitError)
              return
            }
            setActionError(null)
            setAttachments((current) => [...current, ...files])
          }}
          onRemoveAttachment={(index) =>
            setAttachments((current) =>
              current.filter((_, itemIndex) => itemIndex !== index),
            )
          }
          onReplaceAttachment={(index, file) => {
            const next = attachments.map((item, itemIndex) =>
              itemIndex === index ? file : item,
            )
            if (!attachmentsFit({ files: next })) {
              setActionError(attachmentLimitError)
              return
            }
            setActionError(null)
            setAttachments(next)
          }}
          model={
            modelSettings.data
              ? {
                  settings: modelSettings.data,
                  modelId,
                  effort,
                  disabled: busy || !canChangeModel,
                  triggerRef: modelTriggerRef,
                  onChange: (nextModelId) =>
                    void changeSettings({ modelId: nextModelId }),
                  onEffortChange: (nextEffort) =>
                    void changeSettings({ effort: nextEffort }),
                }
              : null
          }
          queued={{
            messages: queuedMessages,
            open: queueOpen,
            disabled: busy || sending,
            onToggle: () => setQueueOpen((open) => !open),
            onUpdate: (id, text) =>
              setQueuedMessages((current) =>
                current.map((item) => (item.id === id ? { ...item, text } : item)),
              ),
            onDelete: (id) =>
              setQueuedMessages((current) => current.filter((item) => item.id !== id)),
            onSend: (message) => void sendQueued(message),
            onSendAll: () => {
              queuePaused.current = false
              if (!busy && !sending && queuedMessages[0])
                void sendQueued(queuedMessages[0])
            },
            onSteer: () => {
              queuePaused.current = false
            },
          }}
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
            (!queueReady ||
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
              : 'Ask this agent anything…'
          }
          maxLength={12000}
        />
      </div>
      {setupCta.dialog}
    </div>
  )
}
