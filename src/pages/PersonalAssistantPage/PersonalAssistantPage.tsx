import type { PersonalAssistantTab } from '../../hooks/useHashRoute'
import { JobsPanel } from '../../modules/jobs/ui'

/**
 * Global Personal Assistant page accessed from the Homepage: renders the Jobs
 * panel inside the shared `GlobalShell` (which owns the header and left Agents
 * sidebar).
 */
export function PersonalAssistantPage(props: {
  tab: PersonalAssistantTab
  conversationId?: string
  onNavigate?: (to: string) => void
  onOpenConversation?: (conversationId: string) => void
}) {
  const openChat = (conversationId: string): void => {
    if (props.onOpenConversation) {
      props.onOpenConversation(conversationId)
      return
    }
    props.onNavigate?.(
      `#/personal-assistant?conversation=${encodeURIComponent(conversationId)}`,
    )
  }

  return (
    <div className='flex min-h-0 flex-1 flex-col overflow-y-auto'>
      <JobsPanel onOpenConversation={openChat} />
    </div>
  )
}
