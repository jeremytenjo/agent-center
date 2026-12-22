import { useState } from 'react'

import {
  agentDraftKey,
  clearAgentDraft,
  readAgentDraft,
  writeAgentDraft,
} from '../../../../lib/agentDrafts/agentDrafts'
import { useDraftAttachments } from '../../../../lib/useDraftAttachments/useDraftAttachments'

/**
 * The composer's unsent text and files for one conversation. Both survive a
 * reload: the text in the agent draft store, the files in draft attachments.
 */
export function useConversationDraft(props: { conversationId: string }) {
  const [text, setText] = useState(() =>
    readAgentDraft('conversation', props.conversationId),
  )
  const {
    attachments,
    setAttachments,
    ready: attachmentsReady,
    error: storageError,
  } = useDraftAttachments({
    draftKey: agentDraftKey('conversation', props.conversationId),
  })

  /** Replaces the text and saves it. */
  const write = (value: string): void => {
    setText(value)
    writeAgentDraft('conversation', props.conversationId, value)
  }
  /** Empties the text and forgets the saved copy. */
  const clearText = (): void => {
    setText('')
    clearAgentDraft('conversation', props.conversationId)
  }
  /** Empties the text and the attachments. */
  const clear = (): void => {
    clearText()
    setAttachments([])
  }

  return {
    text,
    write,
    clearText,
    clear,
    attachments,
    setAttachments,
    attachmentsReady,
    storageError,
  }
}
