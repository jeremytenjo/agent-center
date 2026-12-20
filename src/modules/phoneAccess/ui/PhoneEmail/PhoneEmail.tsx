import { useMemo, useState } from 'react'
import {
  EllipsisIcon,
  MailIcon,
  PenSquareIcon,
  RefreshCwIcon,
  SearchIcon,
  X,
} from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import {
  emailContactPhotosSchema,
  type EmailContactPhotos,
  type EmailFolder,
} from '../../../../schemas/email.schema'
import {
  EmailFolderPicker,
  EmailInboxList,
  EmailListSkeleton,
  emailContactPhotosPath,
  errorMessage,
  PHONE_EMAIL_ACCOUNT,
  PHONE_EMAIL_SEARCH_STORAGE,
  readStoredEmailSearch,
  SETTLE_VERB,
  useEmailAccounts,
  useEmailInbox,
  useEmailResource,
} from '../../../email/ui'
import { PhoneEmailSearch } from '../PhoneEmailSearch/PhoneEmailSearch'
import { PhoneEmailShell } from '../PhoneEmailShell/PhoneEmailShell'
import { PhonePullToRefresh } from '../PhonePullToRefresh/PhonePullToRefresh'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import {
  PhoneSettleToast,
  PhoneSwipeToSettleRow,
} from '../PhoneSwipeToSettle/PhoneSwipeToSettle'
import { phoneHref } from '../phoneRoute/phoneRoute'

/** Email homepage on the phone PWA: the shared inbox with phone navigation, swipe and pull to refresh. */
export function PhoneEmail() {
  return (
    <PhoneEmailShell>
      <PhoneInbox />
    </PhoneEmailShell>
  )
}

function PhoneInbox() {
  const {
    resource: accounts,
    accounts: accountList,
    activeAccount,
    select,
  } = useEmailAccounts({ memory: PHONE_EMAIL_ACCOUNT })
  const [folder, setFolder] = useState<EmailFolder>('inbox')
  const [searchOpen, setSearchOpen] = useState(
    () => readStoredEmailSearch({ storage: PHONE_EMAIL_SEARCH_STORAGE }).open,
  )
  const inbox = useEmailInbox({ accountId: activeAccount?.id ?? null, folder })
  const contactPhotos = useEmailResource<EmailContactPhotos>({
    path: activeAccount ? emailContactPhotosPath({ accountId: activeAccount.id }) : null,
    schema: emailContactPhotosSchema,
    config: { revalidateOnFocus: false, shouldRetryOnError: false },
  })
  const contactPhotoEmails = useMemo(
    () => new Set(contactPhotos.data?.emails ?? []),
    [contactPhotos.data],
  )
  const refreshing = accounts.isValidating || inbox.list.isValidating
  const refresh = () => Promise.all([accounts.mutate(), inbox.refresh()])

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title='Email'
        {...(activeAccount
          ? { subtitle: activeAccount.email ?? activeAccount.label }
          : {})}
        action={
          <>
            {activeAccount ? (
              <Button
                variant='outline'
                size='icon-lg'
                className='size-11 touch-manipulation'
                aria-label='Search email'
                onClick={() => setSearchOpen(true)}
              >
                <SearchIcon />
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant='outline'
                  size='icon-lg'
                  className='size-11 touch-manipulation'
                  aria-label='Email menu'
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align='end'
                className='w-64 max-w-[calc(100vw-1.5rem)]'
              >
                {accountList.length > 0 ? (
                  <>
                    <DropdownMenuLabel>Accounts</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                      value={activeAccount?.id ?? ''}
                      onValueChange={select}
                    >
                      {accountList.map((account) => (
                        <DropdownMenuRadioItem
                          key={account.id}
                          value={account.id}
                          className='min-h-11 touch-manipulation py-2'
                        >
                          <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                            <span className='truncate text-sm font-medium'>
                              {account.label}
                            </span>
                            {account.email && account.email !== account.label ? (
                              <span className='truncate text-xs text-muted-foreground'>
                                {account.email}
                              </span>
                            ) : null}
                          </span>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                    <DropdownMenuSeparator />
                  </>
                ) : null}
                <DropdownMenuItem
                  className='min-h-11 touch-manipulation py-2 pl-8'
                  onSelect={() => void refresh()}
                >
                  <span className='pointer-events-none absolute left-2 flex size-4 items-center justify-center'>
                    <RefreshCwIcon
                      aria-hidden='true'
                      className={cn(
                        'size-4 shrink-0',
                        refreshing && 'motion-safe:animate-spin',
                      )}
                    />
                  </span>
                  <span>Refresh</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {activeAccount ? (
              <Button
                size='icon-lg'
                className='size-11 touch-manipulation'
                asChild
                aria-label='Compose email'
              >
                <a
                  href={phoneHref({ name: 'emailCompose', accountId: activeAccount.id })}
                >
                  <PenSquareIcon />
                </a>
              </Button>
            ) : null}
          </>
        }
      />
      <PhonePullToRefresh onRefresh={refresh}>
        {/* The search covers the inbox; hide it from assistive tech meanwhile. */}
        <main
          aria-hidden={searchOpen ? 'true' : undefined}
          inert={searchOpen}
          className='flex flex-col gap-4 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'
        >
          {accounts.error ? (
            <ErrorState
              message={errorMessage(accounts.error)}
              onRetry={() => void accounts.mutate()}
            />
          ) : !accounts.data ? (
            <section className='flex flex-col gap-2'>
              <Skeleton aria-hidden='true' className='mx-1 h-3 w-24' />
              <EmailListSkeleton />
            </section>
          ) : accountList.length === 0 ? (
            <div className='flex flex-col items-center gap-2 rounded-2xl border bg-card p-6 text-center'>
              <span
                aria-hidden='true'
                className='flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground'
              >
                <MailIcon className='size-5' />
              </span>
              <p className='text-sm font-medium'>No email accounts connected</p>
              <p className='text-xs text-pretty text-muted-foreground'>
                Connect a Gmail account in Agent Center on your Mac to read and reply from
                your phone.
              </p>
            </div>
          ) : activeAccount ? (
            <section aria-label='Email conversations' className='flex flex-col gap-2'>
              <EmailFolderPicker
                folder={folder}
                onChange={setFolder}
                className='-mx-3 px-3'
              />
              {inbox.actionError ? (
                <div
                  role='alert'
                  className='flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-xs text-pretty text-destructive'
                >
                  <span className='min-w-0 flex-1'>{inbox.actionError}</span>
                  <button
                    type='button'
                    aria-label='Dismiss error'
                    onClick={inbox.clearActionError}
                    className='-my-1 -mr-1 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-lg hover:bg-destructive/15'
                  >
                    <X className='size-3.5' />
                  </button>
                </div>
              ) : null}
              <EmailInboxList
                inbox={inbox}
                accountId={activeAccount.id}
                folder={folder}
                contactPhotoEmails={contactPhotoEmails}
                wrapRow={(thread, row) => (
                  <PhoneSwipeToSettleRow
                    id={thread.id}
                    label={thread.subject || thread.from}
                    action='archive'
                    onSettle={() => void inbox.archive(thread)}
                  >
                    {row}
                  </PhoneSwipeToSettleRow>
                )}
              />
            </section>
          ) : null}
        </main>
      </PhonePullToRefresh>
      <PhoneSettleToast
        settled={inbox.settled}
        verb={inbox.settled ? SETTLE_VERB[inbox.settled.action] : undefined}
        hasBottomTabs
        undoing={inbox.undoing}
        onUndo={() => void inbox.undo()}
      />
      {activeAccount && searchOpen ? (
        <PhoneEmailSearch
          key={activeAccount.id}
          accountId={activeAccount.id}
          accountLabel={activeAccount.email ?? activeAccount.label}
          loadedThreads={inbox.threads}
          contactPhotoEmails={contactPhotoEmails}
          onClose={() => setSearchOpen(false)}
        />
      ) : null}
    </div>
  )
}
