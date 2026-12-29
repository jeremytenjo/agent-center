import { useRef, useState } from 'react'
import type {
  EmailReplyMode,
  EmailReplyTarget,
} from '../../../../../schemas/email.schema'
import { projectStorageKey } from '../../../../../utils/project/projectStorage/projectStorage'
import { useDraftAttachments } from '../../../../conversations/lib/useDraftAttachments/useDraftAttachments'
import type { resolveReplyRecipients } from '../../../core/replyRecipients/replyRecipients'
import { errorMessage } from '../../emailData/emailData'
import { validateEmailAttachments } from '../../utils/emailAttachments/emailAttachments'
import { useEmailDraftText } from '../../utils/useEmailDraftText/useEmailDraftText'

export type ReplyOptions = ReturnType<typeof resolveReplyRecipients>
export type SendReply = (
  body: string,
  files: File[],
  mode: EmailReplyMode,
  target: EmailReplyTarget,
) => Promise<void>

/** A thread's saved reply draft and its attachments, validated and sent together. */
export function useReplyDraft(props: {
  accountId: string
  threadId: string
  messageId?: string
  reply: ReplyOptions
  replyAll: ReplyOptions
  disabled?: boolean
  onReply: SendReply
}) {
  const draftKey = projectStorageKey({
    key: `email-reply:${props.accountId}:${props.threadId}`,
  })
  const [body, setBodyText] = useEmailDraftText({ key: `${draftKey}:body` })
  const [mode, saveMode] = useEmailDraftText({ key: `${draftKey}:mode` })
  const replyMode: EmailReplyMode = mode === 'reply' ? 'reply' : 'reply-all'
  const [reviewed, setReviewed] = useEmailDraftText({ key: `${draftKey}:target` })
  const recipients = replyMode === 'reply-all' ? props.replyAll : props.reply
  const target =
    props.messageId && recipients.toHeader
      ? { messageId: props.messageId, to: recipients.toHeader, cc: recipients.ccHeader }
      : null
  const targetKey = target ? JSON.stringify(target) : ''
  const needsReview = Boolean(reviewed && reviewed !== targetKey)
  const rememberTarget = () => {
    if (!reviewed && targetKey) setReviewed(targetKey)
  }
  const setBody = (value: string) => {
    rememberTarget()
    setBodyText(value)
  }
  const reviewTarget = () => {
    setReviewed(targetKey)
    setError(null)
  }
  const setReplyMode = (value: EmailReplyMode) => {
    const next = value === 'reply-all' ? props.replyAll : props.reply
    saveMode(value)
    setReviewed(
      props.messageId && next.toHeader
        ? JSON.stringify({
            messageId: props.messageId,
            to: next.toHeader,
            cc: next.ccHeader,
          })
        : '',
    )
  }
  const {
    attachments,
    setAttachments,
    ready: attachmentsReady,
    error: attachmentError,
  } = useDraftAttachments({ draftKey })
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addFiles = (picked: File[]): void => {
    if (picked.length === 0 || !attachmentsReady) return
    const next = [...attachments, ...picked]
    const check = validateEmailAttachments({ files: next })
    if (!check.ok) {
      setError(check.message)
      return
    }
    setError(null)
    rememberTarget()
    setAttachments(next)
  }

  const removeAttachment = (index: number): void => {
    setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))
    setError(null)
  }

  const submitting = useRef(false)
  const canSend =
    Boolean(target) &&
    !needsReview &&
    (Boolean(body.trim()) || attachments.length > 0) &&
    !sending &&
    !props.disabled &&
    attachmentsReady

  const send = async (): Promise<void> => {
    const trimmed = body.trim()
    if (!canSend || !target || submitting.current) return
    submitting.current = true
    rememberTarget()
    setSending(true)
    setError(null)
    try {
      await props.onReply(trimmed, attachments, replyMode, target)
      setBodyText('')
      saveMode('')
      setReviewed('')
      setAttachments([])
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      submitting.current = false
      setSending(false)
    }
  }

  return {
    replyMode,
    setReplyMode,
    recipients,
    needsReview,
    reviewTarget,
    body,
    setBody,
    attachments,
    attachmentError,
    sending,
    error,
    addFiles,
    removeAttachment,
    canSend,
    send,
  }
}
