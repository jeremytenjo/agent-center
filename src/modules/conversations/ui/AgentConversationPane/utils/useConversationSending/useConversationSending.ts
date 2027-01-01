import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import {
  useOptimisticMessages,
  type OptimisticChatMessage,
} from '../../../../lib/useOptimisticMessages/useOptimisticMessages'
import { useStickToBottom } from '../../../../../../utils/lib/useStickToBottom/useStickToBottom'
import { apiPost } from '../../../../../../utils/api/api/api'
import { loadConversationAttachments } from '../loadConversationAttachments/loadConversationAttachments'
import { useConversationSendQueue } from '../useConversationSendQueue/useConversationSendQueue'
import { uploadChatAttachments } from '../../../../lib/uploadChatAttachments/uploadChatAttachments'
import { useConversationPending } from '../useConversationPending/useConversationPending'
import type { MutableRefObject } from 'react'
import type { AgentConversationPaneHandle } from '../../AgentConversationPane'
import type { usePaneConversation } from '../usePaneConversation/usePaneConversation'

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The conversation request failed.'

/** Sending, queueing, retrying and stopping messages in one conversation. */
export function useConversationSending(props: {
  pane: ReturnType<typeof usePaneConversation>
  scroll: ReturnType<typeof useStickToBottom>
  pending: ReturnType<typeof useConversationPending>
  optimistic: ReturnType<typeof useOptimisticMessages>
  setActionError: (error: string | null) => void
  typedAnswerRef: MutableRefObject<((text: string) => boolean) | null>
  ref?: Ref<AgentConversationPaneHandle>
  onSendAvailabilityChange?: (available: boolean) => void
}) {
  const { scroll, pending, optimistic, setActionError, typedAnswerRef } = props
  const { conversation, busy, composerDraft, conversationPath } = props.pane
  const refresh = () => props.pane.inspection.mutate()
  const draft = composerDraft.text
  const { attachments } = composerDraft
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [stopping, setStopping] = useState(false)
  const [continuing, setContinuing] = useState(false)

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
      const uploaded = await uploadChatAttachments({
        files,
        ...(props.pane.scope === 'global' ? { scope: 'global' } : {}),
      })
      // Another device may have started a turn or queued messages since this
      // one looked; the server then queues this message behind them.
      const result = await apiPost<{ queued?: boolean }>({
        path: conversationPath('/messages'),
        body: { message: text, attachments: uploaded.attachments, queueIfBusy: true },
      })
      if (result?.queued) {
        optimistic.remove(optimisticId)
        pending.clear()
      }
      await refresh()
      return true
    } catch (error) {
      // The failed bubble shows the reason with Retry; a second alert repeats it.
      optimistic.markFailed(optimisticId, messageOf(error))
      pending.clear()
      return false
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const queue = useConversationSendQueue({
    conversationId: props.pane.conversationId,
    loadedId: conversation?.id,
    busy,
    sending,
    conversationPath,
    view: props.pane.inspection.data?.messageQueue,
    refresh,
    scope: props.pane.scope,
    send,
  })

  const canSend =
    Boolean(conversation) &&
    !busy &&
    !sending &&
    !props.pane.inspection.data?.ownershipUncertain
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
    if (!busy && !sending && !queue.composer.messages.length) {
      void send()
      return
    }
    if (!queue.ready || (!draft.trim() && !attachments.length)) return
    queue.enqueue({ text: draft.trim(), files: attachments })
    composerDraft.clear()
  }

  const retries = messageRetries({
    pane: props.pane,
    send,
    optimistic,
    setActionError,
  })
  const stop = async (): Promise<void> => {
    pending.clear()
    setStopping(true)
    setActionError(null)
    try {
      await apiPost({
        path: conversationPath('/stop'),
        body: {},
      })
      await refresh()
    } catch (error) {
      setActionError(messageOf(error))
    } finally {
      setStopping(false)
    }
  }

  const continueQueued = async (): Promise<void> => {
    if (continuing || busy) return
    setContinuing(true)
    setActionError(null)
    pending.begin()
    try {
      await apiPost({
        path: conversationPath('/continue'),
        body: {},
      })
      await refresh()
    } catch (error) {
      pending.clear()
      setActionError(messageOf(error))
    } finally {
      setContinuing(false)
    }
  }

  return {
    sending,
    stopping,
    continuing,
    queue,
    canSend,
    send,
    submitMessage,
    stop,
    continueQueued,
    ...retries,
  }
}

/** Editing, retrying and regenerating sent messages with their attachments. */
function messageRetries(props: {
  pane: ReturnType<typeof usePaneConversation>
  send: (override?: { text: string; files: File[] }) => Promise<boolean>
  optimistic: ReturnType<typeof useOptimisticMessages>
  setActionError: (error: string | null) => void
}) {
  const { send, optimistic, setActionError } = props
  const { conversation, composerDraft } = props.pane
  const { setAttachments } = composerDraft
  const loadAttachments = async (ids: string[]): Promise<File[]> =>
    (
      await loadConversationAttachments({
        conversationId: props.pane.conversationId,
        messages: conversation?.messages ?? [],
        ids,
        ...(props.pane.scope ? { scope: props.pane.scope } : {}),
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
  return { editMessage, retryMessage, regenerate, retryOptimistic }
}
