import { useEffect, useId, useMemo, useState } from 'react'
import useSWR from 'swr'
import { Loader2Icon, SendIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Input } from '../../../../components/ui/input'
import { Textarea } from '../../../../components/ui/textarea'
import { useApiResource } from '../../../../hooks/useApiResource'
import { cn } from '../../../../lib/utils'
import { emailContactSearchSchema } from '../../../../schemas/email.schema'
import { apiGet } from '../../../../utils/api'
import {
  EMAIL_EVENTS,
  emailContactsPath,
  emailThreadsPath,
  sendEmail,
  type EmailThreadsResponse,
} from '../utils/emailApi/emailApi'
import {
  applyEmailRecipient,
  collectEmailRecipients,
  currentRecipientToken,
  normalizeRecipientList,
  suggestEmailRecipients,
} from '../utils/emailRecipients/emailRecipients'

const CONTACT_SEARCH_DELAY_MS = 200

const contactHints: Record<string, string | null> = {
  ok: null,
  unavailable: null,
  reconnect: 'Reconnect Gmail to include all your Google contacts.',
  'enable-api':
    'Turn on the People API in your Google Cloud project to include your Google contacts.',
}

/** Modal composer for sending a new email from the selected account. */
export function EmailComposeDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  accountId: string
  accountLabel: string
  /** The account's own address, left out of the To suggestions. */
  accountEmail?: string
  onSent: () => void
}) {
  const [to, setTo] = useState('')
  const [toFocused, setToFocused] = useState(false)
  const [activeSuggestion, setActiveSuggestion] = useState(0)
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const listboxId = useId()

  // People from the inbox and sent folders feed the To suggestions.
  const inboxResource = useApiResource<EmailThreadsResponse>({
    path: props.open
      ? emailThreadsPath({ accountId: props.accountId, folder: 'inbox' })
      : null,
    events: EMAIL_EVENTS,
  })
  const sentResource = useApiResource<EmailThreadsResponse>({
    path: props.open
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
        excludeEmails: [props.accountEmail, props.accountLabel].filter(
          (item): item is string => Boolean(item),
        ),
      }),
    [inboxResource.data, sentResource.data, props.accountEmail, props.accountLabel],
  )
  // Google contacts are searched for the address being typed, after a short pause.
  const { token } = currentRecipientToken({ value: to })
  const [contactQuery, setContactQuery] = useState('')
  useEffect(() => {
    const timer = window.setTimeout(() => setContactQuery(token), CONTACT_SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [token])
  const contactsPath =
    props.open && contactQuery
      ? emailContactsPath({ accountId: props.accountId, query: contactQuery })
      : null
  const contactSearch = useSWR(
    contactsPath,
    (path: string) => apiGet({ path, schema: emailContactSearchSchema }),
    { revalidateOnFocus: false, keepPreviousData: true, dedupingInterval: 60_000 },
  )
  const searched = token ? (contactSearch.data?.contacts ?? []) : []
  const contactHint = contactHints[contactSearch.data?.status ?? 'ok']
  const { suggestions } = suggestEmailRecipients({ value: to, recipients, searched })
  const showSuggestions = toFocused && dismissedFor !== to && suggestions.length > 0
  const highlighted = Math.min(activeSuggestion, suggestions.length - 1)

  const pickSuggestion = (email: string): void => {
    setTo(applyEmailRecipient({ value: to, email }).value)
    setActiveSuggestion(0)
  }
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (): Promise<void> => {
    if (!to.trim() || !subject.trim() || !body.trim() || sending) return
    setSending(true)
    setError(null)
    try {
      await sendEmail({
        accountId: props.accountId,
        to: normalizeRecipientList({ value: to }).value,
        subject: subject.trim(),
        body: body.trim(),
      })
      setTo('')
      setSubject('')
      setBody('')
      props.onSent()
      props.onOpenChange(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>New email</DialogTitle>
          <DialogDescription>From {props.accountLabel}</DialogDescription>
        </DialogHeader>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <div className='relative'>
            <Input
              autoFocus
              inputMode='email'
              autoCapitalize='none'
              autoCorrect='off'
              autoComplete='off'
              role='combobox'
              aria-autocomplete='list'
              aria-expanded={showSuggestions}
              aria-controls={listboxId}
              aria-activedescendant={
                showSuggestions ? `${listboxId}-${highlighted}` : undefined
              }
              value={to}
              onChange={(event) => {
                setTo(event.target.value)
                setActiveSuggestion(0)
              }}
              onFocus={() => setToFocused(true)}
              onBlur={() => setToFocused(false)}
              onKeyDown={(event) => {
                if (!showSuggestions) return
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setActiveSuggestion((highlighted + 1) % suggestions.length)
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setActiveSuggestion(
                    (highlighted - 1 + suggestions.length) % suggestions.length,
                  )
                } else if (event.key === 'Enter' || event.key === 'Tab') {
                  const choice = suggestions[highlighted]
                  if (!choice) return
                  event.preventDefault()
                  pickSuggestion(choice.email)
                } else if (event.key === 'Escape') {
                  // Close the list without closing the dialog.
                  event.preventDefault()
                  event.stopPropagation()
                  setDismissedFor(to)
                }
              }}
              placeholder='To (e.g. alex@example.com)'
              aria-label='To'
              disabled={sending}
            />
            {showSuggestions && (
              <ul
                id={listboxId}
                role='listbox'
                aria-label='Suggested recipients'
                className='absolute inset-x-0 top-full z-50 mt-1 flex max-h-64 flex-col overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md'
              >
                {suggestions.map((suggestion, index) => (
                  <li
                    key={suggestion.email}
                    id={`${listboxId}-${index}`}
                    role='option'
                    aria-selected={index === highlighted}
                    // Keep focus in the input so the keyboard stays open on phones.
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveSuggestion(index)}
                    onClick={() => pickSuggestion(suggestion.email)}
                    className={cn(
                      'flex min-h-11 cursor-pointer flex-col justify-center rounded-sm px-2 py-1.5 text-sm',
                      index === highlighted && 'bg-accent text-accent-foreground',
                    )}
                  >
                    <span className='truncate'>
                      {suggestion.name || suggestion.email}
                    </span>
                    {suggestion.name && (
                      <span className='truncate text-xs text-muted-foreground'>
                        {suggestion.email}
                      </span>
                    )}
                  </li>
                ))}
                {contactHint && (
                  <li
                    role='presentation'
                    className='px-2 py-1.5 text-xs text-muted-foreground'
                  >
                    {contactHint}
                  </li>
                )}
              </ul>
            )}
          </div>
          <Input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder='Subject'
            aria-label='Subject'
            disabled={sending}
          />
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder='Write your message…'
            aria-label='Message body'
            rows={8}
            disabled={sending}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void submit()
              }
            }}
          />
          {error && (
            <p role='alert' className='text-xs text-destructive'>
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type='submit'
              disabled={sending || !to.trim() || !subject.trim() || !body.trim()}
            >
              {sending ? (
                <Loader2Icon className='size-3.5 animate-spin' />
              ) : (
                <SendIcon data-icon='inline-start' />
              )}
              Send
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
