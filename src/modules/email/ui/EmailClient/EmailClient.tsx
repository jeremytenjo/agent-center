import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeftIcon, ChevronDownIcon, MailIcon, PlusIcon } from 'lucide-react'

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
import { useHostCapability } from '../../../../lib/host/hostCapabilities'
import { usePhoneLayout } from '../../../../lib/host/usePhoneLayout'
import { matchesApiEvent } from '../../../../lib/apiEvents/matchesApiEvent/matchesApiEvent'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../../../lib/apiEvents/subscribeApiEvents/subscribeApiEvents'
import {
  emailContactPhotosSchema,
  type EmailAccount,
  type EmailContactPhotos,
} from '../../../../schemas/email.schema'
import { ConnectEmailDialog } from '../ConnectEmailDialog/ConnectEmailDialog'
import { EmailAccountList } from '../EmailAccountList/EmailAccountList'
import { EmailComposeDialog } from '../EmailComposeDialog/EmailComposeDialog'
import {
  EmailShellProvider,
  notifyEmailChanged,
  useEmailResource,
  type EmailShell,
} from '../emailData/emailData'
import {
  DESKTOP_EMAIL_ACCOUNT,
  useEmailAccounts,
} from '../useEmailAccounts/useEmailAccounts'
import {
  disconnectEmail,
  EMAIL_EVENTS,
  emailContactPhotosPath,
} from '../utils/emailApi/emailApi'
import { DesktopInbox } from './DesktopInbox/DesktopInbox'

const DESKTOP_EMAIL_SCOPE = 'desktop-email'

/** Live refresh from the desktop server's event stream. */
const subscribeToEmailEvents = (onChange: () => void): (() => void) => {
  const subscription = subscribeApiEvents({
    listener: (event) => {
      if (
        event.type === API_EVENTS_RECONNECTED ||
        matchesApiEvent({ event, filter: EMAIL_EVENTS }).matches
      )
        onChange()
    },
  })
  return () => subscription.unsubscribe()
}

type EmailClientProps = {
  initialAccountId?: string
  initialThreadId?: string
  onThreadChange?: (props: { accountId: string; threadId: string | null }) => void
  onAccountChange?: (accountId: string | null) => void
  /** Shows a thread's agent conversation; without it the action is not offered. */
  onOpenConversation?: (props: {
    accountId: string
    threadId: string
    conversationId: string
  }) => void
  compact?: boolean
}

/**
 * Reusable Email client used on both the global Email page (`#/email`) and
 * inside each project's Email workspace tab. It runs the same email hooks and
 * components as the phone app, with the desktop layout around them.
 */
export function EmailClient(props: EmailClientProps) {
  const { onOpenConversation } = props
  const phone = usePhoneLayout()
  const shell = useMemo<EmailShell>(
    () => ({
      scope: DESKTOP_EMAIL_SCOPE,
      touch: phone,
      subscribe: subscribeToEmailEvents,
      ...(onOpenConversation ? { openConversation: onOpenConversation } : {}),
    }),
    [onOpenConversation, phone],
  )
  return (
    <EmailShellProvider shell={shell}>
      <DesktopEmailClient {...props} />
    </EmailShellProvider>
  )
}

function DesktopEmailClient(props: EmailClientProps) {
  const accounts = useEmailAccounts({
    memory: DESKTOP_EMAIL_ACCOUNT,
    ...(props.initialAccountId !== undefined
      ? { accountId: props.initialAccountId }
      : {}),
  })
  const activeAccount = accounts.activeAccount
  const detectedClis = accounts.detectedClis
  const canManageAccounts = useHostCapability('email.manage')
  const [connectOpen, setConnectOpen] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [disconnecting, setDisconnecting] = useState<EmailAccount | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  const { onAccountChange } = props
  const selectAccount = useCallback(
    (accountId: string | null) => {
      accounts.select(accountId)
      onAccountChange?.(accountId)
    },
    [accounts, onAccountChange],
  )

  const contactPhotos = useEmailResource<EmailContactPhotos>({
    path: activeAccount ? emailContactPhotosPath({ accountId: activeAccount.id }) : null,
    schema: emailContactPhotosSchema,
    config: { revalidateOnFocus: false, shouldRetryOnError: false },
  })
  const contactPhotoEmails = useMemo(
    () => new Set(contactPhotos.data?.emails ?? []),
    [contactPhotos.data],
  )

  const flashStatus = useCallback((message: string) => setStatusMessage(message), [])
  useEffect(() => {
    if (!statusMessage) return
    const timer = window.setTimeout(() => setStatusMessage(null), 3000)
    return () => window.clearTimeout(timer)
  }, [statusMessage])

  if (accounts.resource.error && !accounts.resource.data) {
    return (
      <div role='alert' className='p-6 text-sm text-destructive'>
        Could not load email accounts:{' '}
        {accounts.resource.error instanceof Error
          ? accounts.resource.error.message
          : String(accounts.resource.error)}
      </div>
    )
  }

  if (!accounts.resource.data) {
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
                  <Skeleton className='size-10 shrink-0 rounded-full' />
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
            accounts={accounts.accounts}
            canManage={canManageAccounts}
            onSelect={(id) => selectAccount(id)}
            onAdd={() => setConnectOpen(true)}
            onDisconnect={setDisconnecting}
            compact={props.compact}
          />
        </div>
      ) : (
        <DesktopInbox
          // Siblings need distinct keys: sharing the account id with the compose
          // dialog left the previous account's inbox mounted after a switch.
          key={`inbox:${activeAccount.id}`}
          account={activeAccount}
          contactPhotoEmails={contactPhotoEmails}
          {...(props.initialThreadId ? { initialThreadId: props.initialThreadId } : {})}
          onThreadChange={
            props.onThreadChange
              ? (threadId) =>
                  props.onThreadChange?.({ accountId: activeAccount.id, threadId })
              : undefined
          }
          onCompose={() => setComposeOpen(true)}
          status={statusMessage}
          onStatus={flashStatus}
          accountBar={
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
                  {accounts.accounts.map((account) => (
                    <DropdownMenuItem
                      key={account.id}
                      onSelect={() => selectAccount(account.id)}
                    >
                      <span className='truncate'>{account.label}</span>
                    </DropdownMenuItem>
                  ))}
                  {canManageAccounts ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setConnectOpen(true)}>
                        <PlusIcon className='mr-1.5 size-3.5' />
                        Connect another email
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          }
        />
      )}

      <ConnectEmailDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        detectedClis={detectedClis}
        onConnected={(accountId) => {
          void accounts.resource.mutate()
          if (accountId) selectAccount(accountId)
        }}
      />

      {activeAccount && (
        <EmailComposeDialog
          key={`compose:${activeAccount.id}`}
          open={composeOpen}
          onOpenChange={setComposeOpen}
          accountId={activeAccount.id}
          accountLabel={activeAccount.label}
          {...(activeAccount.email ? { accountEmail: activeAccount.email } : {})}
          onSent={() => {
            flashStatus('Email sent')
            notifyEmailChanged({ scope: DESKTOP_EMAIL_SCOPE })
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
                  if (activeAccount?.id === account.id) selectAccount(null)
                  void accounts.resource.mutate()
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
