import { EmailClient } from '../../modules/email/ui'

/**
 * Global Email page (`#/email`): connected accounts and inbox view inside the
 * shared `GlobalShell` (which owns the header and left Agents sidebar).
 */
export function EmailPage(props: {
  accountId?: string
  threadId?: string
  onNavigate: (to: string) => void
}) {
  return (
    <main className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
      <EmailClient
        initialAccountId={props.accountId}
        initialThreadId={props.threadId}
        onAccountChange={(accountId) =>
          props.onNavigate(
            accountId ? `#/email/${encodeURIComponent(accountId)}` : '#/email',
          )
        }
      />
    </main>
  )
}
