import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { ListChecksIcon, MessageCircleMoreIcon } from 'lucide-react'

import type { AppPage } from '../AppPageHeader/AppPageHeader'
import { PersonalAssistantSidebar } from '@agent-center/modules/conversations/ui/PersonalAssistantSidebar/PersonalAssistantSidebar'
import { Skeleton } from '@agent-center/components/ui/skeleton'
import { cn } from 'cn'
import { phoneScrollUnder } from './phoneInsets'
import { PhoneHeader, PhoneLayout, PhoneSections, type PhoneMainTab } from './PhoneLayout'

function PhonePageFallback() {
  return (
    <div
      role='status'
      aria-label='Loading page'
      className='flex min-h-0 flex-1 flex-col gap-3 p-4'
    >
      <Skeleton className='h-10 w-full rounded-lg' />
      <Skeleton className='h-20 w-full rounded-xl' />
      <Skeleton className='h-20 w-full rounded-xl' />
      <Skeleton className='h-20 w-full rounded-xl' />
    </div>
  )
}

const readAssistantSection = (): 'chat' | 'jobs' =>
  typeof window !== 'undefined' &&
  /^#\/personal-assistant\/jobs(?:$|[/?])/.test(window.location.hash)
    ? 'jobs'
    : 'chat'

const TABS: Record<AppPage, PhoneMainTab> = {
  projects: 'projects',
  browser: 'projects',
  'personal-assistant': 'personal',
  email: 'email',
  settings: 'settings',
}

/** Page titles the mobile global header shows. */
const TITLES: Record<AppPage, string> = {
  projects: 'Projects',
  browser: 'Browser',
  'personal-assistant': 'Personal Assistant',
  email: 'Email',
  settings: 'Settings',
}

const ASSISTANT_SECTIONS = [
  { value: 'chat', label: 'Chat', icon: <MessageCircleMoreIcon /> },
  { value: 'jobs', label: 'Jobs', icon: <ListChecksIcon /> },
] as const

/**
 * The global pages on a phone. The Personal Assistant's conversations (the
 * same list the desktop rail shows) and its jobs are sections; a conversation,
 * also one opened from Email, fills the screen.
 */
export function PhoneGlobalShell(props: {
  page: AppPage
  conversationId?: string
  onSelectConversation?: (conversationId: string) => void
  onClearConversation?: () => void
  /** An open email thread fills the screen with its own floating bars. */
  hideBars?: boolean
  children: ReactNode
}) {
  const [assistantSection, setAssistantSection] = useState<'chat' | 'jobs'>(
    readAssistantSection,
  )
  useEffect(() => {
    const sync = (): void => setAssistantSection(readAssistantSection())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const assistant = props.page === 'personal-assistant'
  // Email and the Assistant's chat list scroll their own lists under the bars.
  const scrollUnder = phoneScrollUnder(props.page !== 'email')
  const conversation = props.conversationId ? (
    <PersonalAssistantSidebar
      embedded
      conversationId={props.conversationId}
      onSelectConversation={props.onSelectConversation}
      onClearConversation={props.onClearConversation}
    />
  ) : null
  if (conversation)
    return (
      <PhoneLayout tab={TABS[props.page]} hideNavigation>
        <div className='flex min-h-0 flex-1 flex-col'>{conversation}</div>
        <div hidden>
          <Suspense fallback={null}>{props.children}</Suspense>
        </div>
      </PhoneLayout>
    )
  return (
    <PhoneLayout tab={TABS[props.page]} hideBottomBar={props.hideBars}>
      {props.hideBars ? null : (
        <PhoneHeader title={TITLES[props.page]}>
          {assistant ? (
            <PhoneSections
              label='Personal Assistant sections'
              value={assistantSection}
              sections={ASSISTANT_SECTIONS}
              onValueChange={(next) => {
                setAssistantSection(next)
                window.location.hash =
                  next === 'jobs' ? '#/personal-assistant/jobs' : '#/personal-assistant'
              }}
            />
          ) : null}
        </PhoneHeader>
      )}
      {assistant && assistantSection === 'chat' ? (
        <div className='flex min-h-0 flex-1 flex-col'>
          <PersonalAssistantSidebar
            embedded
            onSelectConversation={props.onSelectConversation}
            onClearConversation={props.onClearConversation}
          />
          <div hidden>
            <Suspense fallback={null}>{props.children}</Suspense>
          </div>
        </div>
      ) : (
        <main
          {...scrollUnder}
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain',
            scrollUnder.className,
          )}
        >
          <Suspense fallback={<PhonePageFallback />}>{props.children}</Suspense>
        </main>
      )}
    </PhoneLayout>
  )
}
