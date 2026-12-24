import { useEffect } from 'react'
import type { ComposerCommand } from '../../../modules/conversations/ui/ComposerInput/ComposerInput'
import { type ComposerQueuedMessage } from '../../../modules/conversations/lib/useConversationQueue/useConversationQueue'
import {
  clearAgentDraft,
  writeAgentDraft,
} from '../../../modules/conversations/lib/agentDrafts/agentDrafts'
import { apiPost } from '../../../utils/api/api/api'
import type { AgentCenterPageProps } from '../AgentCenterPage'
import type { useFeatureAgentSession } from '../useFeatureAgentSession/useFeatureAgentSession'
import { useAgentManagement } from './useAgentManagement/useAgentManagement'
import {
  useModelChange,
  usePendingRequestActions,
  useSendMessage,
} from './useFeatureAgentActionsParts/useFeatureAgentActionsParts'

/** Composer commands that fill in a prompt for the person to send. */
const commandPrompts: Partial<Record<ComposerCommand, string>> = {
  review:
    'Review the current changes in this feature. Report correctness issues, risks, missing tests, and concrete fixes.',
  plan: 'Break this work into a step-by-step implementation plan with file-level changes, risks, and verification steps.',
  summarize:
    'Summarize the current state of this feature: what is done, open decisions, blockers, and the next actions.',
}

export function useFeatureAgentActions({
  page: props,
  featureAgentSession,
}: {
  page: AgentCenterPageProps
  featureAgentSession: ReturnType<typeof useFeatureAgentSession>
}) {
  const {
    setMessage,
    selected,
    draftAgentId,
    setMentionedFiles,
    setQueuedMessages,
    composerRef,
    queuedMessages,
    setDelivery,
    messagesRef,
    stickToBottom,
    setAtBottom,
    sourceControlBusy,
    sourceControlStatus,
    setSourceControlBusy,
    sourceControlBasePath,
    mutateSourceControlStatus,
    setSourceControlToast,
    modelTriggerRef,
    sourceControlPanel,
    fileInput,
    attachmentDraftError,
    queueError,
  } = featureAgentSession
  const pending = usePendingRequestActions({ session: featureAgentSession })
  const { send, initialMessageSent } = useSendMessage({
    page: props,
    session: featureAgentSession,
  })
  const models = useModelChange({ session: featureAgentSession })
  const agents = useAgentManagement({ session: featureAgentSession })
  const { createAgent } = agents

  const updateMessage = (value: string): void => {
    setMessage(value)
    if (selected && draftAgentId) writeAgentDraft(selected.featureId, draftAgentId, value)
  }

  const addMentionedFile = (path: string): void => {
    setMentionedFiles((current) =>
      current.includes(path) ? current : [...current, path],
    )
  }

  const removeMentionedFile = (path: string): void => {
    setMentionedFiles((current) => current.filter((item) => item !== path))
  }

  const updateQueuedMessage = (id: string, text: string): void => {
    setQueuedMessages((current) =>
      current.map((item) => (item.id === id ? { ...item, text } : item)),
    )
  }

  const removeQueuedMessage = (id: string): void =>
    setQueuedMessages((current) => current.filter((item) => item.id !== id))

  const sendQueuedNow = (message: ComposerQueuedMessage): void => {
    setQueuedMessages((current) => current.filter((item) => item.id !== message.id))
    void send({ text: message.text, files: message.files, force: true })
  }

  const steerQueuedMessages = async (): Promise<void> => {
    if (queuedMessages.length === 0) return
    const batch = queuedMessages
    setQueuedMessages([])
    for (const message of batch)
      await send({ text: message.text, files: message.files, force: true })
  }

  const handleMessagesScroll = (): void => {
    const element = messagesRef.current
    if (!element) return
    const bottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    stickToBottom.current = bottom
    setAtBottom(bottom)
  }

  const scrollToLatest = (): void => {
    stickToBottom.current = true
    setAtBottom(true)
    const element = messagesRef.current
    if (element) element.scrollTop = element.scrollHeight
    window.setTimeout(() => composerRef.current?.focus(), 0)
  }

  const generatePushCommit = async (): Promise<void> => {
    if (sourceControlBusy || !sourceControlStatus?.changedFiles) return
    setSourceControlBusy(true)
    let generatedMessage = ''
    try {
      const generated = await apiPost<{ message: string }>({
        path: `${sourceControlBasePath}/generate-message`,
        body: {},
      })
      generatedMessage = generated.message
      await apiPost({
        path: `${sourceControlBasePath}/commit`,
        body: { message: generated.message },
      })
      await apiPost({ path: `${sourceControlBasePath}/push`, body: {} })
      await mutateSourceControlStatus()
      setSourceControlToast({
        ok: true,
        text: 'Committed and pushed.',
        preview: generated.message,
      })
    } catch (failure) {
      setSourceControlToast({
        ok: false,
        text: failure instanceof Error ? failure.message : String(failure),
        ...(generatedMessage ? { preview: generatedMessage } : {}),
      })
    } finally {
      setSourceControlBusy(false)
    }
  }

  const runComposerCommand = (command: ComposerCommand): void => {
    if (!selected) return
    if (command === 'model') {
      modelTriggerRef.current?.click()
      return
    }
    if (command === 'source-control') {
      sourceControlPanel.open()
      return
    }
    if (command === 'new-agent') {
      void createAgent()
      return
    }
    if (command === 'attach') {
      fileInput.current?.click()
      return
    }
    if (command === 'clear') {
      updateMessage('')
      setMentionedFiles([])
      if (draftAgentId) clearAgentDraft(selected.featureId, draftAgentId)
      return
    }
    if (command === 'settings') {
      window.location.hash = '#/agent-center/settings/general'
      return
    }
    if (command === 'feature') {
      window.location.hash = `#/features/${encodeURIComponent(selected.featureId)}/summary`
      return
    }
    const prompt = commandPrompts[command]
    if (prompt) {
      updateMessage(prompt)
      window.setTimeout(() => composerRef.current?.focus(), 0)
    }
  }

  useEffect(() => {
    if (attachmentDraftError || queueError)
      setDelivery(attachmentDraftError || queueError || '')
  }, [attachmentDraftError, queueError])
  return {
    ...pending,
    ...models,
    ...agents,
    send,
    updateMessage,
    runComposerCommand,
    addMentionedFile,
    removeMentionedFile,
    generatePushCommit,
    updateQueuedMessage,
    removeQueuedMessage,
    sendQueuedNow,
    steerQueuedMessages,
    handleMessagesScroll,
    initialMessageSent,
    scrollToLatest,
  }
}
