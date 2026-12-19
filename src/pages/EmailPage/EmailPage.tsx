import { EmailClient } from '../../modules/email/ui'

/**
 * Global Email page (`#/email`): connected accounts and inbox view inside the
 * shared `GlobalShell` (which owns the header and left Agents sidebar).
 */
export function EmailPage(props: {
  accountId?: string
  threadId?: string
  compact?: boolean
  embedded?: boolean
  onNavigate?: (to: string) => void
}) {
  const Container = props.embedded ? 'div' : 'main'
  return (
    <Container className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
      <EmailClient
        compact={props.compact}
        initialAccountId={props.accountId}
        initialThreadId={props.threadId}
        onAccountChange={
          props.onNavigate
            ? (accountId) =>
                props.onNavigate?.(
                  accountId ? `#/email/${encodeURIComponent(accountId)}` : '#/email',
                )
            : undefined
        }
      />
    </Container>
  )
}
