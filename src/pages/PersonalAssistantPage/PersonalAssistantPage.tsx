import { AppPageHeader } from '../../components/AppPageHeader/AppPageHeader'
import { PersonalAssistantSidebar } from '../../components/PersonalAssistantSidebar/PersonalAssistantSidebar'
import type { PersonalAssistantTab } from '../../hooks/useHashRoute'
import { JobsPanel } from '../../modules/jobs/ui'

/**
 * Global Personal Assistant page accessed from the Homepage: chat is always
 * fixed in the left sidebar (like a project's Agents rail) while Jobs live
 * in the main pane on the right.
 */
export function PersonalAssistantPage(props: {
  tab: PersonalAssistantTab
  conversationId?: string
  onNavigate: (to: string) => void
}) {
  const openChat = (conversationId: string): void => {
    props.onNavigate(
      `#/personal-assistant?conversation=${encodeURIComponent(conversationId)}`,
    )
  }

  return (
    <div className='flex h-full min-h-screen flex-col bg-background text-foreground'>
      <AppPageHeader page='personal-assistant' />
      <div className='flex min-h-0 flex-1 overflow-hidden'>
        <PersonalAssistantSidebar
          conversationId={props.conversationId}
          onSelectConversation={openChat}
        />
        <div className='flex min-w-0 flex-1 flex-col overflow-y-auto'>
          <JobsPanel onOpenConversation={openChat} />
        </div>
      </div>
    </div>
  )
}
