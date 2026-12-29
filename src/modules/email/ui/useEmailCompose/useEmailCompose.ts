import { useRestoreDraft } from './useRestoreDraft/useRestoreDraft'
import type { OutboxDraft } from '../../../../schemas/email.schema'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import useSWR from 'swr'

import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import { emailContactSearchSchema } from '../../../../schemas/email.schema'
import { apiGet } from '../../../../utils/api/api/api'
import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { useEmailDraftText } from '../utils/useEmailDraftText/useEmailDraftText'
import { useCopyRecipients } from './useCopyRecipients/useCopyRecipients'
import { useSaveGmailDraft } from './useSaveGmailDraft/useSaveGmailDraft'
import { useComposeAttachments } from './useComposeAttachments/useComposeAttachments'
import { deleteGmailDraft } from '../utils/emailDraftApi/emailDraftApi'
import {
  EMAIL_EVENTS,
  emailContactsPath,
  emailThreadsPath,
  sendEmail,
  replyToThread,
  type EmailThreadsResponse,
} from '../utils/emailApi/emailApi'
import { encodeEmailAttachments } from '../utils/emailAttachments/emailAttachments'
import {
  applyEmailRecipient,
  collectEmailRecipients,
  currentRecipientToken,
  normalizeRecipientList,
  recipientFieldError,
  suggestEmailRecipients,
  type EmailRecipient,
} from '../utils/emailRecipients/emailRecipients'

const CONTACT_SEARCH_DELAY_MS = 200

const contactHints: Record<string, string | null> = {
  ok: null,
  unavailable: null,
  reconnect: 'Reconnect Gmail to include all your Google contacts.',
  'enable-api':
    'Turn on the People API in your Google Cloud project to include your Google contacts.',
}

export type EmailComposeState = {
  reply?: string
  to: string
  /** Cc and Bcc, saved with the draft. */
  copies: ReturnType<typeof useCopyRecipients>
  subject: string
  body: string
  attachments: File[]
  sending: boolean
  canSend: boolean
  error: string | null
  fieldErrors: Record<'to' | 'cc' | 'bcc' | 'subject' | 'body', string | null>
  listboxId: string
  suggestions: EmailRecipient[]
  showSuggestions: boolean
  highlighted: number
  contactHint: string | null
  setTo: (value: string) => void
  setSubject: (value: string) => void
  setBody: (value: string) => void
  addAttachments: (files: File[]) => void
  removeAttachment: (index: number) => void
  setToFocused: (focused: boolean) => void
  setActiveSuggestion: (index: number) => void
  pickSuggestion: (props: { email: string }) => void
  handleToKeyDown: (props: { event: KeyboardEvent<HTMLInputElement> }) => void
  submit: () => Promise<void>
  /** Saves the message as a Gmail draft and empties the composer; true when saved. */
  saveDraft: () => Promise<boolean>
  savingDraft: boolean
}

/**
 * Who the To field can suggest: people from the inbox and sent folders, and
 * Google contacts matching the address being typed. Null searches nothing.
 */
function useRecipientCandidates(props: {
  accountId: string | null
  to: string
  excludeEmails: string[]
}) {
  // People from the inbox and sent folders feed the To suggestions.
  const inboxResource = useApiResource<EmailThreadsResponse>({
    path: props.accountId
      ? emailThreadsPath({ accountId: props.accountId, folder: 'inbox' })
      : null,
    events: EMAIL_EVENTS,
  })
  const sentResource = useApiResource<EmailThreadsResponse>({
    path: props.accountId
      ? emailThreadsPath({ accountId: props.accountId, folder: 'sent' })
      : null,
    events: EMAIL_EVENTS,
  })

  const { recipients } = useMemo(
    () =>
      collectEmailRecipients({
        threads: [
          ...(sentResource.data?.threads ?? []),
          ...(inboxResource.data?.threads ?? []),
        ],
        excludeEmails: props.excludeEmails,
      }),
    [inboxResource.data, sentResource.data, props.excludeEmails.join('\n')],
  )

  // Google contacts are searched for the address being typed, after a short pause.
  const { token } = currentRecipientToken({ value: props.to })
  const [contactQuery, setContactQuery] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setContactQuery(token), CONTACT_SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [token])

  const contactsPath =
    props.accountId && contactQuery
      ? emailContactsPath({ accountId: props.accountId, query: contactQuery })
      : null
  const contactSearch = useSWR(
    contactsPath,
    (path: string) => apiGet({ path, schema: emailContactSearchSchema }),
    { revalidateOnFocus: false, dedupingInterval: 60_000 },
  )

  const searched =
    token && token === contactQuery ? (contactSearch.data?.contacts ?? []) : []
  const contactHint = contactHints[contactSearch.data?.status ?? 'ok'] ?? null

  return { recipients, searched, contactHint }
}

function handleRecipientSuggestionKey(props: {
  event: KeyboardEvent<HTMLInputElement>
  showSuggestions: boolean
  highlighted: number
  suggestions: readonly EmailRecipient[]
  to: string
  setActiveSuggestion: (index: number) => void
  pickSuggestion: (props: { email: string }) => void
  setDismissedFor: (value: string | null) => void
}): void {
  if (
    !props.showSuggestions ||
    props.event.nativeEvent.isComposing ||
    props.event.keyCode === 229
  )
    return
  const { event, highlighted, suggestions } = props
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    props.setActiveSuggestion((highlighted + 1) % suggestions.length)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    props.setActiveSuggestion(highlighted <= 0 ? suggestions.length - 1 : highlighted - 1)
  } else if (event.key === 'Enter') {
    const choice = suggestions[highlighted]
    if (!choice) return
    event.preventDefault()
    props.pickSuggestion({ email: choice.email })
  } else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    props.setDismissedFor(props.to)
  }
}

function useToAutocomplete(props: {
  draftKey: string
  accountId: string | null
  excludeEmails: string[]
}) {
  const [to, setToValue] = useEmailDraftText({ key: `${props.draftKey}:to` })
  const [toFocused, setToFocused] = useState(false)
  const [activeSuggestion, setActiveSuggestion] = useState(-1)
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const listboxId = useId()

  const { recipients, searched, contactHint } = useRecipientCandidates({
    accountId: props.accountId,
    to,
    excludeEmails: props.excludeEmails,
  })
  const { suggestions } = suggestEmailRecipients({ value: to, recipients, searched })
  const showSuggestions = toFocused && dismissedFor !== to && suggestions.length > 0
  const highlighted = Math.min(activeSuggestion, Math.max(suggestions.length - 1, 0))

  const setTo = (value: string): void => {
    setToValue(value)
    setActiveSuggestion(-1)
  }

  const pickSuggestion = ({ email }: { email: string }): void => {
    setToValue(applyEmailRecipient({ value: to, email }).value)
    setActiveSuggestion(-1)
  }

  const handleToKeyDown = ({ event }: { event: KeyboardEvent<HTMLInputElement> }): void =>
    handleRecipientSuggestionKey({
      event,
      showSuggestions,
      highlighted,
      suggestions,
      to,
      setActiveSuggestion,
      pickSuggestion,
      setDismissedFor,
    })

  return {
    to,
    listboxId,
    suggestions,
    showSuggestions,
    highlighted,
    contactHint,
    setTo,
    setToFocused,
    setActiveSuggestion,
    pickSuggestion,
    handleToKeyDown,
  }
}

/** Shared state, recipient autocomplete, and submission flow for composing an email. */
export function useEmailCompose(props: {
  enabled: boolean
  accountId: string | null
  accountLabel?: string
  accountEmail?: string
  draftScope?: string
  recovered?: OutboxDraft
  initialSubject?: string
  initialBody?: string
  /** The Gmail draft this message was opened from; sending it deletes the draft. */
  gmailDraftId?: string
  onDraftSaved?: () => void
  onSent: () => void
}): { compose: EmailComposeState } {
  const draftKey = projectStorageKey({
    key: props.draftScope ?? `email-compose:${props.accountId}`,
  })
  const recipient = useToAutocomplete({
    draftKey,
    accountId: props.enabled ? props.accountId : null,
    excludeEmails: [props.accountEmail, props.accountLabel].filter(
      (item): item is string => Boolean(item),
    ),
  })
  const { to } = recipient
  const copies = useCopyRecipients({ draftKey })
  const [subject, setSubject] = useEmailDraftText({
    key: `${draftKey}:subject`,
    ...(props.initialSubject !== undefined ? { initialValue: props.initialSubject } : {}),
  })
  const [body, setBody] = useEmailDraftText({
    key: `${draftKey}:body`,
    ...(props.initialBody !== undefined ? { initialValue: props.initialBody } : {}),
  })
  const [error, setError] = useState<string | null>(null)
  const {
    attachments,
    setAttachments,
    attachmentsReady,
    attachmentError,
    addAttachments,
    removeAttachment,
  } = useComposeAttachments({ draftKey, setError })
  const recovered = props.recovered
  const reply = recovered?.kind === 'reply' ? recovered : null
  const replyLabel = useRestoreDraft({
    recovered,
    attachmentsReady,
    draftKey,
    recipient,
    copies,
    setAttachments,
  })
  const [sending, setSending] = useState(false)
  const fieldErrors = {
    to: recipientFieldError({ value: to, required: true }).error,
    cc: recipientFieldError({ value: copies.cc }).error,
    bcc: recipientFieldError({ value: copies.bcc }).error,
    subject: subject.trim().length > 500 ? 'Use 500 characters or fewer.' : null,
    body: body.trim().length > 100_000 ? 'Use 100,000 characters or fewer.' : null,
  }
  const submitting = useRef(false)
  const canSend =
    Boolean(props.accountId) &&
    Boolean(reply || subject.trim()) &&
    (reply ? !fieldErrors.body : !Object.values(fieldErrors).some(Boolean)) &&
    (Boolean(body.trim()) || attachments.length > 0) &&
    attachmentsReady &&
    !sending

  const clearFields = () => {
    recipient.setTo('')
    copies.clear()
    setSubject('')
    setBody('')
    setAttachments([])
  }
  const draft = useSaveGmailDraft({
    accountId: props.accountId,
    ...(props.gmailDraftId ? { draftId: props.gmailDraftId } : {}),
    values: { to, cc: copies.cc, bcc: copies.bcc, subject, body, attachments },
    clear: clearFields,
    setError,
    ...(props.onDraftSaved ? { onSaved: props.onDraftSaved } : {}),
  })
  const submit = async (): Promise<void> => {
    if (!props.accountId || !canSend || submitting.current) return
    submitting.current = true
    setSending(true)
    setError(null)
    try {
      const encoded = attachments.length
        ? (await encodeEmailAttachments({ files: attachments })).attachments
        : undefined
      if (reply) {
        const { attachments: _original, ...input } = reply.input
        await replyToThread({
          ...input,
          threadId: reply.threadId,
          body: body.trim(),
          ...(encoded?.length ? { attachments: encoded } : {}),
        })
      } else
        await sendEmail({
          accountId: props.accountId,
          to: normalizeRecipientList({ value: to }).value,
          ...copies.send,
          subject: subject.trim(),
          body: body.trim(),
          ...(encoded?.length ? { attachments: encoded } : {}),
        })
      clearFields()
      if (props.gmailDraftId)
        void deleteGmailDraft({
          accountId: props.accountId,
          draftId: props.gmailDraftId,
        }).catch(() => undefined)
      props.onSent()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      submitting.current = false
      setSending(false)
    }
  }

  return {
    compose: {
      ...replyLabel,
      ...recipient,
      copies,
      subject,
      body,
      attachments,
      sending,
      canSend,
      error: error ?? attachmentError,
      fieldErrors,
      setSubject,
      setBody,
      addAttachments,
      removeAttachment,
      submit,
      ...draft,
    },
  }
}
