import { useEffect, useState, type ReactNode } from 'react'
import { BookOpenIcon, LayersIcon, MessageSquareIcon } from 'lucide-react'

import { readAgentChatParam, readAgentConversationParam } from '../../lib/agentFeatureUrl'
import type { Route } from '../../hooks/useHashRoute'
import { PhoneLayout, PhoneSections } from './PhoneLayout'

export type PhoneProjectSection = 'chat' | 'features' | 'hq'

const SECTIONS = [
  { value: 'chat', label: 'Chat', href: '#/', icon: <MessageSquareIcon /> },
  { value: 'features', label: 'Features', href: '#/features', icon: <LayersIcon /> },
  { value: 'hq', label: 'HQ', href: '#/hq', icon: <BookOpenIcon /> },
] as const

/** The project section a route belongs to on a phone, or null for other project pages. */
export function phoneProjectSection(route: Route): PhoneProjectSection | null {
  if (route.name === 'home' || route.name === 'workspace') return 'chat'
  if (
    route.name === 'features' ||
    route.name === 'feature' ||
    route.name === 'feature-history'
  )
    return 'features'
  if (route.name === 'hq') return 'hq'
  return null
}

/** Whether the agents rail shows a chat (a conversation or a feature agent). */
function useRailChatOpen(): boolean {
  const read = (): boolean =>
    Boolean(readAgentConversationParam() ?? readAgentChatParam())
  const [open, setOpen] = useState(read)
  useEffect(() => {
    const sync = (): void => setOpen(read())
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [])
  return open
}

/**
 * A project on a phone: its chat (the agents rail, full width), features and
 * HQ as sections, one at a time. An open chat fills the screen.
 */
export function PhoneProjectShell(props: {
  section: PhoneProjectSection | null
  rail: ReactNode
  children: ReactNode
}) {
  const chatOpen = useRailChatOpen()
  const fullScreenChat = props.section === 'chat' && chatOpen
  return (
    <PhoneLayout tab='projects' hideNavigation={fullScreenChat}>
      {fullScreenChat ? null : (
        <PhoneSections
          label='Project sections'
          value={props.section ?? ''}
          sections={SECTIONS}
          onValueChange={(value) => {
            window.location.hash =
              SECTIONS.find((section) => section.value === value)?.href ?? '#/'
          }}
        />
      )}
      {props.section === 'chat' ? (
        <div className='flex min-h-0 flex-1 flex-col'>{props.rail}</div>
      ) : (
        <main className='flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-4'>
          {props.children}
        </main>
      )}
    </PhoneLayout>
  )
}
