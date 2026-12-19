import { AppPageHeader } from '../../components/AppPageHeader/AppPageHeader'
import { PersonalAssistantSidebar } from '../../components/PersonalAssistantSidebar/PersonalAssistantSidebar'
import { EmailClient } from '../../modules/email/ui'

/**
 * Global Email page (`#/email`): Personal Assistant sidebar on the left for
 * setting up email, asking questions, and composing messages, alongside the
 * connected accounts and inbox view on the right.
 */
export function EmailPage(props: {
  accountId?: string
  threadId?: string
  onNavigate: (to: string) => void
}) {
  return (
    <div className='flex h-full min-h-screen flex-col bg-background text-foreground'>
      <AppPageHeader page='email' />
      <div className='flex min-h-0 flex-1 overflow-hidden'>
        <PersonalAssistantSidebar
          emptyTitle='Personal Assistant'
          emptyBody='Ask me to help set up email, search or summarize threads, compose replies, or answer any questions.'
        />
        <main className='min-w-0 flex-1 overflow-hidden'>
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
      </div>
    </div>
  )
}
