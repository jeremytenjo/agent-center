import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import useSWR from 'swr'

import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import { emailContactSearchSchema } from '../../../../schemas/email.schema'
import { apiGet } from '../../../../utils/api/api/api'
import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { useDraftAttachments } from '../../../conversations/lib/useDraftAttachments/useDraftAttachments'
import { useEmailDraftText } from '../utils/useEmailDraftText/useEmailDraftText'
import { useCopyRecipients } from './useCopyRecipients/useCopyRecipients'
import {
  EMAIL_EVENTS,
  emailContactsPath,
  emailThreadsPath,
  sendEmail,
  type EmailThreadsResponse,
} from '../utils/emailApi/emailApi'
import {
  encodeEmailAttachments,
  validateEmailAttachments,
} from '../utils/emailAttachments/emailAttachments'
import {
  applyEmailRecipient,
  collectEmailRecipients,
  currentRecipientToken,
  normalizeRecipientList,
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

/** Whether a message has a sender, recipients, a subject, and a body or files. */
const hasMessage = (props: {
  accountId: string | null
  to: string
  subject: string
  body: string
  attachments: File[]
}): boolean =>
  Boolean(props.accountId) &&
  Boolean(props.to.trim()) &&
  Boolean(props.subject.trim()) &&
  (Boolean(props.body.trim()) || props.attachments.length > 0)

export type EmailComposeState = {
  to: string
  /** Cc and Bcc, saved with the draft. */
  copies: ReturnType<typeof useCopyRecipients>
  subject: string
  body: string
  attachments: File[]
  sending: boolean
  canSend: boolean
  error: string | null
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
    { revalidateOnFocus: false, keepPreviousData: true, dedupingInterval: 60_000 },
  )

  const searched = token ? (contactSearch.data?.contacts ?? []) : []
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
  if (!props.showSuggestions) return
  const { event, highlighted, suggestions } = props
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    props.setActiveSuggestion((highlighted + 1) % suggestions.length)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    props.setActiveSuggestion((highlighted - 1 + suggestions.length) % suggestions.length)
  } else if (event.key === 'Enter' || event.key === 'Tab') {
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

/** Shared state, recipient autocomplete, and submission flow for composing an email. */
export function useEmailCompose(props: {
  enabled: boolean
  accountId: string | null
  accountLabel?: string
  accountEmail?: string
  draftScope?: string
  initialSubject?: string
  initialBody?: string
  onSent: () => void
}): { compose: EmailComposeState } {
  const draftKey = projectStorageKey({
    key: props.draftScope ?? `email-compose:${props.accountId}`,
  })
  const [to, setToValue] = useEmailDraftText({ key: `${draftKey}:to` })
  const copies = useCopyRecipients({ draftKey })
  const [toFocused, setToFocused] = useState(false)
  const [activeSuggestion, setActiveSuggestion] = useState(0)
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const [subject, setSubject] = useEmailDraftText({
    key: `${draftKey}:subject`,
    ...(props.initialSubject !== undefined ? { initialValue: props.initialSubject } : {}),
  })
  const [body, setBody] = useEmailDraftText({
    key: `${draftKey}:body`,
    ...(props.initialBody !== undefined ? { initialValue: props.initialBody } : {}),
  })
  const {
    attachments,
    setAttachments,
    ready: attachmentsReady,
    error: attachmentError,
  } = useDraftAttachments({ draftKey })
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listboxId = useId()

  const activeAccountId = props.enabled ? props.accountId : null

  const { recipients, searched, contactHint } = useRecipientCandidates({
    accountId: activeAccountId,
    to,
    excludeEmails: [props.accountEmail, props.accountLabel].filter(
      (item): item is string => Boolean(item),
    ),
  })
  const { suggestions } = suggestEmailRecipients({ value: to, recipients, searched })
  const showSuggestions = toFocused && dismissedFor !== to && suggestions.length > 0
  const highlighted = Math.min(activeSuggestion, Math.max(suggestions.length - 1, 0))

  const setTo = (value: string): void => {
    setToValue(value)
    setActiveSuggestion(0)
  }

  const pickSuggestion = ({ email }: { email: string }): void => {
    setToValue(applyEmailRecipient({ value: to, email }).value)
    setActiveSuggestion(0)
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

  const addAttachments = (picked: File[]): void => {
    if (picked.length === 0 || !attachmentsReady) return
    const next = [...attachments, ...picked]
    const check = validateEmailAttachments({ files: next })
    if (!check.ok) {
      setError(check.message)
      return
    }
    setError(null)
    setAttachments(next)
  }

  const removeAttachment = (index: number): void => {
    setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))
    setError(null)
  }

  const ready =
    hasMessage({ accountId: props.accountId, to, subject, body, attachments }) &&
    attachmentsReady
  const canSend = ready && !sending

  const submit = async (): Promise<void> => {
    if (!props.accountId || !canSend) return
    setSending(true)
    setError(null)
    try {
      const encoded = attachments.length
        ? (await encodeEmailAttachments({ files: attachments })).attachments
        : undefined
      await sendEmail({
        accountId: props.accountId,
        to: normalizeRecipientList({ value: to }).value,
        ...copies.send,
        subject: subject.trim(),
        body: body.trim(),
        ...(encoded?.length ? { attachments: encoded } : {}),
      })
      setToValue('')
      copies.clear()
      setSubject('')
      setBody('')
      setAttachments([])
      props.onSent()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSending(false)
    }
  }

  return {
    compose: {
      to,
      copies,
      subject,
      body,
      attachments,
      sending,
      canSend,
      error: error ?? attachmentError,
      listboxId,
      suggestions,
      showSuggestions,
      highlighted,
      contactHint,
      setTo,
      setSubject,
      setBody,
      addAttachments,
      removeAttachment,
      setToFocused,
      setActiveSuggestion,
      pickSuggestion,
      handleToKeyDown,
      submit,
    },
  }
}
