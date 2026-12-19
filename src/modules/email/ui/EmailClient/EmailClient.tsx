import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  MailIcon,
  MessageSquareIcon,
  PlusIcon,
} from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../components/ui/alert-dialog'
import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import { Skeleton } from '../../../../components/ui/skeleton'
import { useApiResource } from '../../../../hooks/useApiResource'
import {
  emailContactPhotosSchema,
  type EmailAccount,
  type EmailContactPhotos,
  type EmailFolder,
  type EmailThreadSummary,
} from '../../../../schemas/email.schema'
import { ConnectEmailDialog } from '../ConnectEmailDialog/ConnectEmailDialog'
import { EmailAccountList } from '../EmailAccountList/EmailAccountList'
import { EmailComposeDialog } from '../EmailComposeDialog/EmailComposeDialog'
import { EmailThreadList } from '../EmailThreadList/EmailThreadList'
import { EmailThreadView } from '../EmailThreadView/EmailThreadView'
import {
  archiveThread,
  disconnectEmail,
  EMAIL_EVENTS,
  emailContactPhotosPath,
  emailThreadPath,
  emailThreadsPath,
  modifyThreadLabels,
  replyToThread,
  trashThread,
  type EmailAccountsResponse,
  type EmailThreadResponse,
  type EmailThreadsResponse,
} from '../utils/emailApi/emailApi'

const DEFAULT_EMAIL_ACCOUNT_STORAGE_KEY = 'agent-center.email-default-account'

const readDefaultEmailAccountId = (): string | null => {
  try {
    return window.localStorage.getItem(DEFAULT_EMAIL_ACCOUNT_STORAGE_KEY) || null
  } catch {
    return null
  }
}

const writeDefaultEmailAccountId = (props: { accountId: string }): void => {
  try {
    window.localStorage.setItem(DEFAULT_EMAIL_ACCOUNT_STORAGE_KEY, props.accountId)
  } catch {
    /* Ignore storage failures. */
  }
}

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
  )
}

/**
 * Reusable Email client used on both the global Email page (`#/email`) and
 * inside each project's Email workspace tab.
 */
export function EmailClient(props: {
  initialAccountId?: string
  initialThreadId?: string
  onAccountChange?: (accountId: string | null) => void
  compact?: boolean
}) {
  const accountsResource = useApiResource<EmailAccountsResponse>({
    path: '/api/email/accounts',
    events: EMAIL_EVENTS,
  })
  const accounts = accountsResource.data?.accounts ?? []
  const detectedClis = accountsResource.data?.detectedClis ?? []

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    props.initialAccountId ?? null,
  )
  const [showingAccountsList, setShowingAccountsList] = useState(false)
  const [folder, setFolder] = useState<EmailFolder>('inbox')
  const [searchInput, setSearchInput] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [pageToken, setPageToken] = useState<string | undefined>(undefined)
  const [extraThreads, setExtraThreads] = useState<EmailThreadSummary[]>([])
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(
    props.initialThreadId ?? null,
  )
  const [hiddenThreadIds, setHiddenThreadIds] = useState<Set<string>>(new Set())
  const [labelOverrides, setLabelOverrides] = useState<
    Map<string, { unread?: boolean; starred?: boolean }>
  >(new Map())
  const [connectOpen, setConnectOpen] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [disconnecting, setDisconnecting] = useState<EmailAccount | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [replyFocusTrigger, setReplyFocusTrigger] = useState(0)

  useEffect(() => {
    if (props.initialAccountId !== undefined) {
      setSelectedAccountId(props.initialAccountId || null)
      if (props.initialAccountId) setShowingAccountsList(false)
    }
  }, [props.initialAccountId])

  useEffect(() => {
    if (props.initialThreadId) {
      setSelectedThreadId(props.initialThreadId)
    }
  }, [props.initialThreadId])

  const storedDefaultId = readDefaultEmailAccountId()
  const defaultAccount =
    (storedDefaultId
      ? accounts.find((account) => account.id === storedDefaultId)
      : undefined) ??
    accounts[0] ??
    null
  const activeAccount =
    accounts.find((account) => account.id === selectedAccountId) ??
    (showingAccountsList ? null : defaultAccount)

  const selectAccount = useCallback(
    (accountId: string | null) => {
      setShowingAccountsList(accountId === null)
      setSelectedAccountId(accountId)
      if (accountId) writeDefaultEmailAccountId({ accountId })
      setSelectedThreadId(null)
      setFolder('inbox')
      setSearchInput('')
      setSubmittedQuery('')
      setPageToken(undefined)
      setExtraThreads([])
      setHiddenThreadIds(new Set())
      setLabelOverrides(new Map())
      setActionError(null)
      props.onAccountChange?.(accountId)
    },
    [props],
  )

  const threadsResource = useApiResource<EmailThreadsResponse>({
    path: activeAccount
      ? emailThreadsPath({
          accountId: activeAccount.id,
          folder,
          query: submittedQuery,
          pageToken,
        })
      : null,
    events: EMAIL_EVENTS,
  })

  const contactPhotosResource = useApiResource<EmailContactPhotos>({
    path: activeAccount ? emailContactPhotosPath({ accountId: activeAccount.id }) : null,
    schema: emailContactPhotosSchema,
  })

  const contactPhotoEmails = useMemo(
    () => new Set(contactPhotosResource.data?.emails ?? []),
    [contactPhotosResource.data],
  )

  const rawThreads = [
    ...(pageToken ? extraThreads : []),
    ...(threadsResource.data?.threads ?? []),
  ]
  const dedupedThreads = rawThreads.filter(
    (thread, index, list) =>
      !hiddenThreadIds.has(thread.id) &&
      list.findIndex((item) => item.id === thread.id) === index,
  )
  const threads: EmailThreadSummary[] = dedupedThreads.map((thread) => {
    const override = labelOverrides.get(thread.id)
    if (!override) return thread
    return {
      ...thread,
      ...(override.unread !== undefined ? { unread: override.unread } : {}),
      ...(override.starred !== undefined ? { starred: override.starred } : {}),
    }
  })

  const selectedThread = threads.find((thread) => thread.id === selectedThreadId) ?? null

  const threadResource = useApiResource<EmailThreadResponse>({
    path:
      activeAccount && selectedThread
        ? emailThreadPath({
            accountId: activeAccount.id,
            threadId: selectedThread.id,
          })
        : null,
    events: EMAIL_EVENTS,
  })

  const flashStatus = useCallback((message: string) => {
    setStatusMessage(message)
  }, [])

  useEffect(() => {
    if (!statusMessage) return
    const timer = window.setTimeout(() => setStatusMessage(null), 3000)
    return () => window.clearTimeout(timer)
  }, [statusMessage])

  const advanceAfterRemove = useCallback(
    (removedId: string) => {
      const index = threads.findIndex((item) => item.id === removedId)
      const next = threads[index + 1] ?? threads[index - 1] ?? null
      setHiddenThreadIds((previous) => new Set(previous).add(removedId))
      if (selectedThreadId === removedId) {
        setSelectedThreadId(next?.id ?? null)
      }
    },
    [threads, selectedThreadId],
  )

  const handleArchive = useCallback(
    async (thread: EmailThreadSummary) => {
      if (!activeAccount) return
      setActionError(null)
      advanceAfterRemove(thread.id)
      flashStatus('Archived')
      try {
        await archiveThread({ accountId: activeAccount.id, threadId: thread.id })
        threadsResource.refresh()
      } catch (reason) {
        setHiddenThreadIds((previous) => {
          const next = new Set(previous)
          next.delete(thread.id)
          return next
        })
        setActionError(reason instanceof Error ? reason.message : String(reason))
      }
    },
    [activeAccount, advanceAfterRemove, flashStatus, threadsResource],
  )

  const handleTrash = useCallback(
    async (thread: EmailThreadSummary) => {
      if (!activeAccount) return
      setActionError(null)
      advanceAfterRemove(thread.id)
      flashStatus('Moved to Trash')
      try {
        await trashThread({ accountId: activeAccount.id, threadId: thread.id })
        threadsResource.refresh()
      } catch (reason) {
        setHiddenThreadIds((previous) => {
          const next = new Set(previous)
          next.delete(thread.id)
          return next
        })
        setActionError(reason instanceof Error ? reason.message : String(reason))
      }
    },
    [activeAccount, advanceAfterRemove, flashStatus, threadsResource],
  )

  const handleToggleUnread = useCallback(
    async (thread: EmailThreadSummary, forceUnread?: boolean) => {
      if (!activeAccount) return
      const nextUnread = forceUnread ?? !thread.unread
      setActionError(null)
      setLabelOverrides((previous) => {
        const next = new Map(previous)
        next.set(thread.id, { ...next.get(thread.id), unread: nextUnread })
        return next
      })
      try {
        await modifyThreadLabels({
          accountId: activeAccount.id,
          threadId: thread.id,
          unread: nextUnread,
        })
      } catch (reason) {
        setActionError(reason instanceof Error ? reason.message : String(reason))
      }
    },
    [activeAccount],
  )

  const handleToggleStar = useCallback(
    async (thread: EmailThreadSummary) => {
      if (!activeAccount) return
      const nextStarred = !thread.starred
      setActionError(null)
      setLabelOverrides((previous) => {
        const next = new Map(previous)
        next.set(thread.id, { ...next.get(thread.id), starred: nextStarred })
        return next
      })
      try {
        await modifyThreadLabels({
          accountId: activeAccount.id,
          threadId: thread.id,
          starred: nextStarred,
        })
      } catch (reason) {
        setActionError(reason instanceof Error ? reason.message : String(reason))
      }
    },
    [activeAccount],
  )

  const handleSelectThread = useCallback(
    (thread: EmailThreadSummary) => {
      setSelectedThreadId(thread.id)
      if (thread.unread) {
        void handleToggleUnread(thread, false)
      }
    },
    [handleToggleUnread],
  )

  // Keyboard shortcuts: j/k navigate, e archive, # delete, u unread, s star, r reply, c compose.
  useEffect(() => {
    if (!activeAccount) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isEditableTarget(event.target)) return
      if (event.key === 'c') {
        event.preventDefault()
        setComposeOpen(true)
        return
      }
      if (event.key === 'j' || event.key === 'ArrowDown') {
        if (!threads.length) return
        event.preventDefault()
        const index = threads.findIndex((item) => item.id === selectedThreadId)
        const next = threads[Math.min(index + 1, threads.length - 1)]
        if (next) handleSelectThread(next)
        return
      }
      if (event.key === 'k' || event.key === 'ArrowUp') {
        if (!threads.length) return
        event.preventDefault()
        const index = threads.findIndex((item) => item.id === selectedThreadId)
        const prev = threads[Math.max(index - 1, 0)]
        if (prev) handleSelectThread(prev)
        return
      }
      if (!selectedThread) return
      if (event.key === 'e') {
        event.preventDefault()
        void handleArchive(selectedThread)
      } else if (event.key === '#') {
        event.preventDefault()
        void handleTrash(selectedThread)
      } else if (event.key === 'u') {
        event.preventDefault()
        void handleToggleUnread(selectedThread)
      } else if (event.key === 's') {
        event.preventDefault()
        void handleToggleStar(selectedThread)
      } else if (event.key === 'r') {
        event.preventDefault()
        setReplyFocusTrigger((count) => count + 1)
      } else if (event.key === 'Escape') {
        setSelectedThreadId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    activeAccount,
    threads,
    selectedThreadId,
    selectedThread,
    handleSelectThread,
    handleArchive,
    handleTrash,
    handleToggleUnread,
    handleToggleStar,
  ])

  if (accountsResource.error && !accountsResource.data) {
    return (
      <div role='alert' className='p-6 text-sm text-destructive'>
        Could not load email accounts: {accountsResource.error}
      </div>
    )
  }

  if (!accountsResource.data) {
    return (
      <div
        role='status'
        aria-label='Loading email accounts'
        className='@container flex h-full min-h-0 flex-col bg-background text-foreground'
      >
        <div className='flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3'>
          <div className='flex items-center gap-2'>
            <Skeleton className='h-7 w-20 rounded-md' />
            <span aria-hidden='true' className='h-4 w-px bg-border' />
            <Skeleton className='h-7 w-40 rounded-md' />
          </div>
          <Skeleton className='h-6 w-20 rounded-md' />
        </div>
        <div className='flex min-h-0 flex-1 overflow-hidden'>
          <div className='flex min-h-0 w-full shrink-0 flex-col border-r border-border @[720px]:w-80 @[1024px]:w-96'>
            <div className='flex flex-col gap-2 border-b border-border p-3'>
              <div className='flex items-center gap-1.5'>
                <Skeleton className='h-8 flex-1 rounded-full' />
                <Skeleton className='size-7 shrink-0 rounded-md' />
              </div>
              <div className='flex items-center gap-1'>
                {[56, 62, 50, 56, 52].map((width, index) => (
                  <Skeleton
                    key={index}
                    className='h-6 shrink-0 rounded-full'
                    style={{ width }}
                  />
                ))}
              </div>
            </div>
            <ul className='flex flex-col gap-0.5 px-2 py-1.5'>
              {Array.from({ length: 5 }, (_, index) => (
                <li
                  key={index}
                  className='flex items-center gap-2.5 rounded-xl px-2.5 py-2.5'
                >
                  <div className='flex shrink-0 items-center gap-1.5'>
                    <span
                      aria-hidden='true'
                      className='size-2 shrink-0 rounded-full bg-transparent'
                    />
                    <Skeleton className='size-10 shrink-0 rounded-full' />
                  </div>
                  <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                    <div className='flex items-center justify-between gap-2'>
                      <Skeleton className='h-3.5 w-2/5' />
                      <Skeleton className='h-3 w-10 shrink-0' />
                    </div>
                    <Skeleton className='h-3 w-3/4' />
                    <Skeleton className='h-3 w-11/12' />
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className='hidden min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-3 p-6 @[720px]:flex'>
            <Skeleton className='size-10 rounded-full' />
            <Skeleton className='h-4 w-40' />
            <Skeleton className='h-3.5 w-56' />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className='@container flex h-full min-h-0 flex-col bg-background text-foreground'>
      {!activeAccount ? (
        <div className='min-h-0 flex-1 overflow-y-auto'>
          <EmailAccountList
            accounts={accounts}
            onSelect={(id) => selectAccount(id)}
            onAdd={() => setConnectOpen(true)}
            onDisconnect={setDisconnecting}
            compact={props.compact}
          />
        </div>
      ) : (
        <>
          {/* Compact account switcher bar */}
          <div className='flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3'>
            <div className='flex min-w-0 items-center gap-1.5'>
              <Button
                size='sm'
                variant='ghost'
                onClick={() => selectAccount(null)}
                aria-label='All email accounts'
              >
                <ArrowLeftIcon data-icon='inline-start' />
                Accounts
              </Button>
              <span aria-hidden='true' className='h-4 w-px bg-border' />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size='sm'
                    variant='ghost'
                    className='max-w-xs gap-1.5 font-medium'
                  >
                    <MailIcon className='size-3.5 shrink-0 text-muted-foreground' />
                    <span className='truncate'>{activeAccount.label}</span>
                    <ChevronDownIcon className='size-3.5 shrink-0 text-muted-foreground' />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='start' className='w-64'>
                  {accounts.map((account) => (
                    <DropdownMenuItem
                      key={account.id}
                      onSelect={() => selectAccount(account.id)}
                    >
                      <span className='truncate'>{account.label}</span>
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setConnectOpen(true)}>
                    <PlusIcon className='mr-1.5 size-3.5' />
                    Connect another email
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className='flex items-center gap-2'>
              {statusMessage && (
                <span
                  role='status'
                  className='rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground'
                >
                  {statusMessage}
                </span>
              )}
              {actionError && (
                <span role='alert' className='text-xs text-destructive'>
                  {actionError}
                </span>
              )}
            </div>
          </div>

          {/* Responsive Inbox: 1-pane master-detail when narrow, 2-pane split when wide */}
          <div className='flex min-h-0 flex-1 overflow-hidden'>
            <div
              className={
                selectedThread
                  ? 'hidden min-h-0 w-full shrink-0 @[720px]:block @[720px]:w-80 @[1024px]:w-96'
                  : 'block min-h-0 w-full shrink-0 @[720px]:w-80 @[1024px]:w-96'
              }
            >
              <EmailThreadList
                accountId={activeAccount.id}
                contactPhotoEmails={contactPhotoEmails}
                folder={folder}
                onFolderChange={(next) => {
                  setFolder(next)
                  setPageToken(undefined)
                  setExtraThreads([])
                  setHiddenThreadIds(new Set())
                  setSelectedThreadId(null)
                }}
                searchInput={searchInput}
                onSearchInputChange={setSearchInput}
                onSearchSubmit={() => {
                  setSubmittedQuery(searchInput)
                  setPageToken(undefined)
                  setExtraThreads([])
                  setHiddenThreadIds(new Set())
                }}
                threads={threads}
                selectedThreadId={selectedThreadId}
                loading={!threadsResource.data}
                error={threadsResource.error}
                hasMore={Boolean(threadsResource.data?.nextPageToken)}
                onLoadMore={() => {
                  if (!threadsResource.data?.nextPageToken) return
                  setExtraThreads(rawThreads)
                  setPageToken(threadsResource.data.nextPageToken)
                }}
                onCompose={() => setComposeOpen(true)}
                onSelectThread={handleSelectThread}
                onArchive={(thread) => void handleArchive(thread)}
                onTrash={(thread) => void handleTrash(thread)}
                onToggleUnread={(thread) => void handleToggleUnread(thread)}
                onToggleStar={(thread) => void handleToggleStar(thread)}
              />
            </div>

            <div
              className={
                selectedThread
                  ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'
                  : 'hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden @[720px]:flex'
              }
            >
              {selectedThread ? (
                <EmailThreadView
                  accountId={activeAccount.id}
                  contactPhotoEmails={contactPhotoEmails}
                  thread={selectedThread}
                  messages={threadResource.data?.messages ?? []}
                  accountEmail={activeAccount.email || activeAccount.label}
                  loading={!threadResource.data}
                  error={threadResource.error}
                  replyFocusTrigger={replyFocusTrigger}
                  onBack={() => setSelectedThreadId(null)}
                  onArchive={() => void handleArchive(selectedThread)}
                  onTrash={() => void handleTrash(selectedThread)}
                  onToggleUnread={() => void handleToggleUnread(selectedThread)}
                  onToggleStar={() => void handleToggleStar(selectedThread)}
                  onReply={async (body) => {
                    await replyToThread({
                      accountId: activeAccount.id,
                      threadId: selectedThread.id,
                      body,
                    })
                    flashStatus('Reply sent')
                    threadResource.refresh()
                    threadsResource.refresh()
                  }}
                />
              ) : (
                <div className='flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground'>
                  <MessageSquareIcon className='size-8 opacity-40' />
                  <p className='text-sm font-medium text-foreground'>
                    Select a conversation
                  </p>
                  <p className='text-xs'>
                    Shortcuts: <kbd className='rounded border px-1'>j</kbd>/
                    <kbd className='rounded border px-1'>k</kbd> navigate ·{' '}
                    <kbd className='rounded border px-1'>e</kbd> archive ·{' '}
                    <kbd className='rounded border px-1'>#</kbd> delete ·{' '}
                    <kbd className='rounded border px-1'>r</kbd> reply ·{' '}
                    <kbd className='rounded border px-1'>c</kbd> compose
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <ConnectEmailDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        detectedClis={detectedClis}
        onConnected={(accountId) => {
          accountsResource.refresh()
          if (accountId) selectAccount(accountId)
        }}
      />

      {activeAccount && (
        <EmailComposeDialog
          open={composeOpen}
          onOpenChange={setComposeOpen}
          accountId={activeAccount.id}
          accountLabel={activeAccount.label}
          {...(activeAccount.email ? { accountEmail: activeAccount.email } : {})}
          onSent={() => {
            flashStatus('Email sent')
            threadsResource.refresh()
          }}
        />
      )}

      <AlertDialog
        open={disconnecting !== null}
        onOpenChange={(open) => {
          if (!open) setDisconnecting(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Disconnect {disconnecting?.label ?? 'this account'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes the account from Agent Center. Your emails stay untouched in
              Gmail.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const account = disconnecting
                setDisconnecting(null)
                if (!account) return
                void disconnectEmail({ id: account.id }).then(() => {
                  if (selectedAccountId === account.id) selectAccount(null)
                  accountsResource.refresh()
                })
              }}
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
