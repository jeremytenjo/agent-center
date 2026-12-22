import type { PersonalAssistantTab } from '@agent-center/app/routing/useHashRoute/useHashRoute'
import { JobsPanel } from '../../modules/jobs/ui'
import { phonePageScroller } from '@agent-center/app/shells/PhoneLayout/phoneInsets'
import { usePhoneLayout } from '@agent-center/utils/host/host/usePhoneLayout'
import { cn } from 'cn'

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
  const phone = usePhoneLayout()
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
    <div className={cn('flex flex-col', phonePageScroller(phone))}>
      <JobsPanel onOpenConversation={openChat} />
    </div>
  )
}
