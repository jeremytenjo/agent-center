import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { ListChecksIcon, MessageSquareIcon } from 'lucide-react'

import type { AppPage } from '../AppPageHeader/AppPageHeader'
import { PersonalAssistantSidebar } from '../PersonalAssistantSidebar/PersonalAssistantSidebar'
import { Skeleton } from '../ui/skeleton'
import { PhoneLayout, PhoneSections, type PhoneMainTab } from './PhoneLayout'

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

/** Page titles the shell shows; the Projects page has its own heading. */
const TITLES: Record<AppPage, string | null> = {
  projects: null,
  browser: 'Browser',
  'personal-assistant': 'Personal Assistant',
  email: 'Email',
  settings: 'Settings',
}

const ASSISTANT_SECTIONS = [
  { value: 'chat', label: 'Chat', icon: <MessageSquareIcon /> },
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
    <PhoneLayout tab={TABS[props.page]}>
      {TITLES[props.page] ? (
        <header className='shrink-0 px-4 pt-3 pb-1'>
          <h1 className='truncate text-xl font-semibold tracking-tight text-balance'>
            {TITLES[props.page]}
          </h1>
        </header>
      ) : null}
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
        <main className='flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain'>
          <Suspense fallback={<PhonePageFallback />}>{props.children}</Suspense>
        </main>
      )}
    </PhoneLayout>
  )
}
