import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import useSWRInfinite from 'swr/infinite'
import {
  ChevronRight,
  EllipsisIcon,
  Loader2Icon,
  MailIcon,
  PenSquareIcon,
  RefreshCwIcon,
  SearchIcon,
  StarIcon,
  X,
} from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import { Badge } from '../../../../components/ui/badge'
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
} from '../../../../schemas/email.schema'
import { apiGet } from '../../../../utils/api'
import {
  archiveThread,
  EmailComposeDialog,
  EmailContactAvatar,
  emailContactPhotosPath,
  emailThreadPath,
  emailThreadsPath,
  extractEmailAddress,
  formatEmailDate,
  formatSenderName,
  unarchiveThread,
  type EmailAccountsResponse,
  type EmailThreadsResponse,
} from '../../../email/ui'
import {
  PhoneEmailSearch,
  readStoredEmailSearch,
} from '../PhoneEmailSearch/PhoneEmailSearch'
import { PhoneEmailInboxSkeleton } from '../PhoneEmailSkeleton/PhoneEmailSkeleton'
import { PhonePullToRefresh } from '../PhonePullToRefresh/PhonePullToRefresh'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import {
  PhoneSettleToast,
  PhoneSwipeToSettleRow,
} from '../PhoneSwipeToSettle/PhoneSwipeToSettle'
import { phoneHref } from '../phoneRoute/phoneRoute'
import { preloadPhoneEndpoint } from '../utils/phoneSwr/phoneSwr'

const SELECTED_ACCOUNT_KEY = 'phone-email-account'

const readStoredAccount = (): string | null => {
  try {
    return sessionStorage.getItem(SELECTED_ACCOUNT_KEY)
  } catch {
    return null
  }
}

const saveStoredAccount = (id: string): void => {
  try {
    sessionStorage.setItem(SELECTED_ACCOUNT_KEY, id)
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
}

/** Email homepage on the phone PWA: conversations with account switching and refresh in the header menu. */
export function PhoneEmail() {
  const accounts = useSWR<EmailAccountsResponse>(
    ['personal', '/api/email/accounts'],
    ([, path]: [string, string]) => apiGet<EmailAccountsResponse>({ path }),
    { revalidateOnFocus: true },
  )
  const [selectedId, setSelectedId] = useState<string | null>(() => readStoredAccount())
  const [composeOpen, setComposeOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(() => readStoredEmailSearch().open)
  const accountList = accounts.data?.accounts ?? []
  const activeAccount =
    accountList.find((item) => item.id === selectedId) ?? accountList[0] ?? null

  useEffect(() => {
    if (activeAccount && activeAccount.id !== selectedId) {
      setSelectedId(activeAccount.id)
      saveStoredAccount(activeAccount.id)
    }
  }, [activeAccount, selectedId])

  const threads = useSWRInfinite<EmailThreadsResponse>(
    (index, previous: EmailThreadsResponse | null) => {
      if (!activeAccount) return null
      if (index > 0 && !previous?.nextPageToken) return null
      return [
        'personal',
        emailThreadsPath({
          accountId: activeAccount.id,
          folder: 'inbox',
          ...(index > 0 && previous?.nextPageToken
            ? { pageToken: previous.nextPageToken }
            : {}),
        }),
      ] as [string, string]
    },
    ([, path]: [string, string]) => apiGet<EmailThreadsResponse>({ path }),
    { revalidateOnFocus: true, revalidateFirstPage: true },
  )

  const pages = threads.data ?? []
  const allThreads = useMemo(() => {
    const seen = new Set<string>()
    const list: EmailThreadsResponse['threads'] = []
    pages.forEach((page) => {
      page.threads.forEach((thread) => {
        if (seen.has(thread.id)) return
        seen.add(thread.id)
        list.push(thread)
      })
    })
    return list
  }, [pages])
  const hasMore = Boolean(pages.at(-1)?.nextPageToken)
  const loadingMore = threads.isValidating && threads.size > pages.length
  const loadMoreRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const sentinel = loadMoreRef.current
    if (!sentinel || !hasMore || loadingMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void threads.setSize((current) => current + 1)
        }
      },
      { rootMargin: '400px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, threads.setSize, allThreads.length])

  const contactPhotosKey = activeAccount
    ? (['personal', emailContactPhotosPath({ accountId: activeAccount.id })] as [
        string,
        string,
      ])
    : null

  const contactPhotos = useSWR<EmailContactPhotos>(
    contactPhotosKey,
    ([, path]: [string, string]) =>
      apiGet<EmailContactPhotos>({ path, schema: emailContactPhotosSchema }),
    { revalidateOnFocus: false, keepPreviousData: true, shouldRetryOnError: false },
  )

  const contactPhotoEmails = useMemo(
    () => new Set(contactPhotos.data?.emails ?? []),
    [contactPhotos.data],
  )

  const selectAccount = (id: string): void => {
    setSelectedId(id)
    saveStoredAccount(id)
  }

  const refreshing = accounts.isValidating || threads.isValidating

  const [recentArchived, setRecentArchived] = useState<{
    id: string
    title: string
    accountId: string
  } | null>(null)
  const [undoing, setUndoing] = useState(false)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    },
    [],
  )

  const withoutThread = (
    current: EmailThreadsResponse[] | undefined,
    id: string,
  ): EmailThreadsResponse[] | undefined =>
    current?.map((page) => ({
      ...page,
      threads: page.threads.filter((item) => item.id !== id),
    }))

  const archive = async (id: string, title: string): Promise<void> => {
    if (!activeAccount) return
    const accountId = activeAccount.id
    setArchiveError(null)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    setRecentArchived({ id, title, accountId })
    toastTimer.current = window.setTimeout(() => setRecentArchived(null), 5000)
    try {
      await threads.mutate(
        async (current) => {
          await archiveThread({ accountId, threadId: id })
          return withoutThread(current, id)
        },
        {
          optimisticData: (current) => withoutThread(current, id) ?? [],
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      )
    } catch (reason) {
      setRecentArchived(null)
      setArchiveError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const undoArchive = async (): Promise<void> => {
    if (!recentArchived || undoing) return
    const target = recentArchived
    setUndoing(true)
    setArchiveError(null)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    try {
      await unarchiveThread({
        accountId: target.accountId,
        threadId: target.id,
      })
      setRecentArchived(null)
      await threads.mutate()
    } catch (reason) {
      setArchiveError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setUndoing(false)
    }
  }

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
              <GlassButton
                size='md'
                icon={<SearchIcon />}
                aria-label='Search email'
                className='size-11 touch-manipulation !px-0'
                onClick={() => setSearchOpen(true)}
              />
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <GlassButton
                  size='md'
                  icon={<EllipsisIcon />}
                  aria-label='Email menu'
                  className='size-11 touch-manipulation !px-0'
                />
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
                      onValueChange={selectAccount}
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
                  onSelect={() => {
                    void accounts.mutate()
                    void threads.mutate()
                  }}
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
              <GlassButton
                size='md'
                material='tinted'
                icon={<PenSquareIcon />}
                aria-label='Compose email'
                className='size-11 touch-manipulation !px-0 bg-primary text-primary-foreground'
                onClick={() => setComposeOpen(true)}
              />
            ) : null}
          </>
        }
      />
      <PhonePullToRefresh
        onRefresh={() => Promise.all([accounts.mutate(), threads.mutate()])}
      >
        <main className='flex flex-col gap-4 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
          {accounts.error ? (
            <ErrorState
              message={
                accounts.error instanceof Error
                  ? accounts.error.message
                  : String(accounts.error)
              }
              onRetry={() => void accounts.mutate()}
            />
          ) : !accounts.data ? (
            <section className='flex flex-col gap-2'>
              <Skeleton aria-hidden='true' className='mx-1 h-3 w-24' />
              <PhoneEmailInboxSkeleton />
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
              <h2 className='px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
                Conversations
              </h2>
              {archiveError ? (
                <div
                  role='alert'
                  className='flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-xs text-pretty text-destructive'
                >
                  <span className='min-w-0 flex-1'>{archiveError}</span>
                  <button
                    type='button'
                    aria-label='Dismiss error'
                    onClick={() => setArchiveError(null)}
                    className='-my-1 -mr-1 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-lg hover:bg-destructive/15'
                  >
                    <X className='size-3.5' />
                  </button>
                </div>
              ) : null}
              {threads.error && pages.length === 0 ? (
                <ErrorState
                  message={
                    threads.error instanceof Error
                      ? threads.error.message
                      : String(threads.error)
                  }
                  onRetry={() => void threads.mutate()}
                />
              ) : !threads.data ? (
                <PhoneEmailInboxSkeleton />
              ) : allThreads.length === 0 ? (
                <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
                  Inbox is empty for {activeAccount.label}.
                </p>
              ) : (
                <>
                  <ul
                    role='list'
                    aria-label='Inbox conversations'
                    className='phone-swipe-list flex flex-col gap-2'
                  >
                    {allThreads.map((thread) => {
                      const sender = formatSenderName({ from: thread.from }).name
                      const senderEmail = extractEmailAddress({ raw: thread.from }).email
                      const hasPhoto = Boolean(
                        senderEmail && contactPhotoEmails.has(senderEmail),
                      )
                      const date = formatEmailDate({ date: thread.date }).label
                      const title = thread.subject || sender
                      return (
                        <PhoneSwipeToSettleRow
                          key={thread.id}
                          id={thread.id}
                          label={title}
                          action='archive'
                          onSettle={(id) => void archive(id, title)}
                        >
                          <a
                            href={phoneHref({
                              name: 'emailThread',
                              accountId: activeAccount.id,
                              threadId: thread.id,
                            })}
                            onPointerDown={() =>
                              preloadPhoneEndpoint({
                                scope: 'personal',
                                path: emailThreadPath({
                                  accountId: activeAccount.id,
                                  threadId: thread.id,
                                }),
                              })
                            }
                            className='flex min-h-20 touch-manipulation items-center gap-3 rounded-xl border bg-card px-3.5 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                          >
                            <span className='flex shrink-0 items-center gap-1.5'>
                              <span
                                aria-label={thread.unread ? 'Unread' : undefined}
                                aria-hidden={thread.unread ? undefined : 'true'}
                                className={cn(
                                  'size-2 shrink-0 rounded-full',
                                  thread.unread ? 'bg-info' : 'bg-transparent',
                                )}
                              />
                              <EmailContactAvatar
                                accountId={activeAccount.id}
                                name={sender}
                                email={senderEmail}
                                hasPhoto={hasPhoto}
                                size='lg'
                              />
                            </span>
                            <span className='flex min-w-0 flex-1 flex-col gap-1'>
                              <span className='flex items-center gap-2'>
                                <span
                                  className={cn(
                                    'min-w-0 flex-1 truncate text-sm',
                                    thread.unread ? 'font-semibold' : 'font-medium',
                                  )}
                                >
                                  {sender}
                                </span>
                                {thread.starred ? (
                                  <StarIcon
                                    aria-label='Starred'
                                    className='size-3.5 shrink-0 fill-warning text-warning'
                                  />
                                ) : null}
                                {thread.messageCount > 1 ? (
                                  <Badge
                                    variant='secondary'
                                    className='px-1.5 text-[11px]'
                                  >
                                    {thread.messageCount}
                                  </Badge>
                                ) : null}
                                <span className='shrink-0 text-xs text-muted-foreground'>
                                  {date}
                                </span>
                              </span>
                              <span
                                className={cn(
                                  'truncate text-sm',
                                  thread.unread
                                    ? 'font-medium text-foreground'
                                    : 'text-foreground/90',
                                )}
                              >
                                {thread.subject || '(No subject)'}
                              </span>
                              {thread.snippet ? (
                                <span className='truncate text-xs text-muted-foreground'>
                                  {thread.snippet}
                                </span>
                              ) : null}
                            </span>
                            <ChevronRight
                              aria-hidden='true'
                              className='size-4 shrink-0 text-muted-foreground'
                            />
                          </a>
                        </PhoneSwipeToSettleRow>
                      )
                    })}
                  </ul>
                  {hasMore || loadingMore ? (
                    <div
                      ref={loadMoreRef}
                      className='flex min-h-10 items-center justify-center py-2 text-xs text-muted-foreground'
                    >
                      {loadingMore ? (
                        <Loader2Icon
                          aria-label='Loading more emails'
                          className='size-4 motion-safe:animate-spin'
                        />
                      ) : null}
                    </div>
                  ) : null}
                  {threads.error && pages.length > 0 ? (
                    <ErrorState
                      message={
                        threads.error instanceof Error
                          ? threads.error.message
                          : String(threads.error)
                      }
                      onRetry={() => void threads.mutate()}
                    />
                  ) : null}
                </>
              )}
            </section>
          ) : null}
        </main>
      </PhonePullToRefresh>
      <PhoneSettleToast
        settled={recentArchived}
        verb='Archived'
        hasBottomTabs
        undoing={undoing}
        onUndo={() => void undoArchive()}
      />
      {activeAccount && searchOpen ? (
        <PhoneEmailSearch
          key={activeAccount.id}
          accountId={activeAccount.id}
          accountLabel={activeAccount.email ?? activeAccount.label}
          loadedThreads={allThreads}
          contactPhotoEmails={contactPhotoEmails}
          onClose={() => setSearchOpen(false)}
        />
      ) : null}
      {activeAccount ? (
        <EmailComposeDialog
          open={composeOpen}
          onOpenChange={setComposeOpen}
          accountId={activeAccount.id}
          accountLabel={activeAccount.email ?? activeAccount.label}
          {...(activeAccount.email ? { accountEmail: activeAccount.email } : {})}
          onSent={() => {
            void threads.mutate()
          }}
        />
      ) : null}
    </div>
  )
}
