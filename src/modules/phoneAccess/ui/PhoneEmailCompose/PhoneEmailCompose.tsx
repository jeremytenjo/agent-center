import { useId } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { Loader2Icon, MailIcon, SendIcon } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import { apiGet } from '../../../../utils/api'
import { useEmailCompose, type EmailAccountsResponse } from '../../../email/ui'
import { useVisualViewport } from '../PhoneChat/useVisualViewport/useVisualViewport'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { phoneHref } from '../phoneRoute/phoneRoute'

const SELECTED_ACCOUNT_KEY = 'phone-email-account'

const readStoredAccount = (): string | null => {
  try {
    return sessionStorage.getItem(SELECTED_ACCOUNT_KEY)
  } catch {
    return null
  }
}

/** Full-screen email composer page for the phone PWA. */
export function PhoneEmailCompose(props: { accountId?: string }) {
  const toId = useId()
  const subjectId = useId()
  const viewport = useVisualViewport()
  const { mutate: globalMutate } = useSWRConfig()

  const accounts = useSWR<EmailAccountsResponse>(
    ['personal', '/api/email/accounts'],
    ([, path]: [string, string]) => apiGet<EmailAccountsResponse>({ path }),
    { revalidateOnFocus: true },
  )

  const accountList = accounts.data?.accounts ?? []
  const preferredId = props.accountId ?? readStoredAccount()
  const activeAccount =
    accountList.find((item) => item.id === preferredId) ?? accountList[0] ?? null
  const accountLabel = activeAccount ? (activeAccount.email ?? activeAccount.label) : null

  const { compose } = useEmailCompose({
    enabled: Boolean(activeAccount),
    accountId: activeAccount?.id ?? null,
    ...(accountLabel ? { accountLabel } : {}),
    ...(activeAccount?.email ? { accountEmail: activeAccount.email } : {}),
    onSent: () => {
      void globalMutate(
        (key) =>
          Array.isArray(key) &&
          key[0] === 'personal' &&
          typeof key[1] === 'string' &&
          key[1].startsWith('/api/email/threads'),
      )
      window.location.hash = phoneHref({ name: 'email' })
    },
  })

  return (
    <div
      className='flex h-dvh flex-col overflow-hidden bg-background'
      style={viewport.style}
    >
      <PhoneHeader
        title='New email'
        {...(accountLabel ? { subtitle: `From ${accountLabel}` } : {})}
        backHref={phoneHref({ name: 'email' })}
        action={
          activeAccount ? (
            <GlassButton
              type='button'
              size='md'
              material='tinted'
              icon={
                compose.sending ? (
                  <Loader2Icon className='motion-safe:animate-spin' />
                ) : (
                  <SendIcon />
                )
              }
              aria-label='Send'
              disabled={!compose.canSend}
              className='size-11 touch-manipulation !px-0 bg-primary text-primary-foreground'
              onClick={() => void compose.submit()}
            />
          ) : undefined
        }
      />
      {accounts.error ? (
        <main className='p-3'>
          <ErrorState
            message={
              accounts.error instanceof Error
                ? accounts.error.message
                : String(accounts.error)
            }
            onRetry={() => void accounts.mutate()}
          />
        </main>
      ) : accounts.data && !activeAccount ? (
        <main className='p-3'>
          <div className='flex flex-col items-center gap-2 rounded-2xl border bg-card p-6 text-center'>
            <span
              aria-hidden='true'
              className='flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground'
            >
              <MailIcon className='size-5' />
            </span>
            <p className='text-sm font-medium'>No email accounts connected</p>
            <p className='text-xs text-pretty text-muted-foreground'>
              Connect a Gmail account in Agent Center on your Mac to send email from your
              phone.
            </p>
          </div>
        </main>
      ) : (
        <form
          className='flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain'
          onSubmit={(event) => {
            event.preventDefault()
            void compose.submit()
          }}
        >
          <div className='relative flex min-h-12 shrink-0 items-center gap-2 border-b px-4'>
            <label
              htmlFor={toId}
              className='shrink-0 text-sm font-medium text-muted-foreground'
            >
              To
            </label>
            <input
              id={toId}
              autoFocus
              inputMode='email'
              autoCapitalize='none'
              autoCorrect='off'
              autoComplete='off'
              role='combobox'
              aria-autocomplete='list'
              aria-expanded={compose.showSuggestions}
              aria-controls={compose.listboxId}
              aria-activedescendant={
                compose.showSuggestions
                  ? `${compose.listboxId}-${compose.highlighted}`
                  : undefined
              }
              value={compose.to}
              onChange={(event) => compose.setTo(event.target.value)}
              onFocus={() => compose.setToFocused(true)}
              onBlur={() => compose.setToFocused(false)}
              onKeyDown={(event) => compose.handleToKeyDown({ event })}
              placeholder='alex@example.com'
              aria-label='To'
              disabled={compose.sending || !activeAccount}
              className='min-h-11 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50'
            />
            {compose.showSuggestions && (
              <ul
                id={compose.listboxId}
                role='listbox'
                aria-label='Suggested recipients'
                className='absolute inset-x-3 top-full z-30 mt-1 flex max-h-60 flex-col overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-md'
              >
                {compose.suggestions.map((suggestion, index) => (
                  <li
                    key={suggestion.email}
                    id={`${compose.listboxId}-${index}`}
                    role='option'
                    aria-selected={index === compose.highlighted}
                    // Keep focus in the input so the keyboard stays open on phones.
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => compose.setActiveSuggestion(index)}
                    onClick={() => compose.pickSuggestion({ email: suggestion.email })}
                    className={cn(
                      'flex min-h-11 cursor-pointer flex-col justify-center rounded-lg px-2.5 py-1.5 text-sm',
                      index === compose.highlighted && 'bg-accent text-accent-foreground',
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
                {compose.contactHint && (
                  <li
                    role='presentation'
                    className='px-2.5 py-1.5 text-xs text-muted-foreground'
                  >
                    {compose.contactHint}
                  </li>
                )}
              </ul>
            )}
          </div>
          <div className='flex min-h-12 shrink-0 items-center gap-2 border-b px-4'>
            <label
              htmlFor={subjectId}
              className='shrink-0 text-sm font-medium text-muted-foreground'
            >
              Subject
            </label>
            <input
              id={subjectId}
              value={compose.subject}
              onChange={(event) => compose.setSubject(event.target.value)}
              placeholder='Subject'
              aria-label='Subject'
              disabled={compose.sending || !activeAccount}
              className='min-h-11 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50'
            />
          </div>
          {compose.error ? (
            <p
              role='alert'
              className='mx-4 mt-3 shrink-0 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
            >
              {compose.error}
            </p>
          ) : null}
          <textarea
            value={compose.body}
            onChange={(event) => compose.setBody(event.target.value)}
            placeholder='Write your message…'
            aria-label='Message body'
            disabled={compose.sending || !activeAccount}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void compose.submit()
              }
            }}
            className='min-h-40 w-full flex-1 resize-none bg-transparent px-4 py-3 pb-[max(env(safe-area-inset-bottom,0px),1rem)] text-base leading-relaxed text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50'
          />
        </form>
      )}
    </div>
  )
}
