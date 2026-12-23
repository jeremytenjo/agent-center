import { usePhoneLayout } from '../../utils/host/host/usePhoneLayout'
import { EmailClient } from '../../modules/email/ui/EmailClient/EmailClient'
import { emailPageHash } from './emailPageHash/emailPageHash'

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
  const phone = usePhoneLayout()
  const Container = props.embedded || phone ? 'div' : 'main'
  return (
    <Container className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
      <EmailClient
        compact={props.compact}
        initialAccountId={props.accountId}
        initialThreadId={props.threadId}
        onThreadChange={
          phone && props.onNavigate
            ? ({ accountId, threadId }) =>
                props.onNavigate?.(
                  emailPageHash({ accountId, ...(threadId ? { threadId } : {}) }),
                )
            : undefined
        }
        onAccountChange={
          props.onNavigate
            ? (accountId) =>
                props.onNavigate?.(emailPageHash(accountId ? { accountId } : {}))
            : undefined
        }
        onOpenConversation={
          props.onNavigate
            ? (target) => props.onNavigate?.(emailPageHash(target))
            : undefined
        }
      />
    </Container>
  )
}
