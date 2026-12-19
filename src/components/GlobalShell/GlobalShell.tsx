import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

import { AppPageHeader, type AppPage } from '../AppPageHeader/AppPageHeader'
import { PersonalAssistantSidebar } from '../PersonalAssistantSidebar/PersonalAssistantSidebar'
import { Skeleton } from '../ui/skeleton'
import {
  openAgentRail,
  useAgentRailOpen,
} from '../../hooks/useAgentRailOpen/useAgentRailOpen'

const GlobalHeaderActionsContext = createContext<HTMLDivElement | null>(null)

export function useGlobalHeaderActionsTarget(): HTMLDivElement | null {
  return useContext(GlobalHeaderActionsContext)
}

/** Portals page-specific header actions into the shared global `AppPageHeader`. */
export function GlobalHeaderActions(props: { children: ReactNode }) {
  const target = useGlobalHeaderActionsTarget()
  if (!target) return null
  return createPortal(props.children, target)
}

/**
 * Persistent shell for all global Agent Center pages (Projects, Personal
 * Assistant, Email, and Settings). Keeps the top navigation bar and the global
 * Personal Assistant `Agents` sidebar mounted across route transitions while
 * leaving individual project windows on `ProjectShell`.
 */
export function GlobalShell(props: {
  page: AppPage
  conversationId?: string
  onSelectConversation?: (conversationId: string) => void
  onClearConversation?: () => void
  children: ReactNode
}) {
  const agentsRail = useAgentRailOpen()
  const [headerActionsTarget, setHeaderActionsTarget] = useState<HTMLDivElement | null>(
    null,
  )

  useEffect(() => {
    if (props.conversationId) openAgentRail()
  }, [props.conversationId])

  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      {agentsRail.open ? (
        <PersonalAssistantSidebar
          conversationId={props.conversationId}
          onSelectConversation={props.onSelectConversation}
          onClearConversation={props.onClearConversation}
        />
      ) : null}
      <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
        <AppPageHeader
          page={props.page}
          actions={
            <div
              ref={setHeaderActionsTarget}
              className='flex flex-wrap items-center gap-2 empty:hidden'
            />
          }
        />
        <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
          <GlobalHeaderActionsContext.Provider value={headerActionsTarget}>
            <Suspense
              fallback={
                <div className='flex h-full flex-col gap-4 bg-background p-6'>
                  <Skeleton className='h-12 w-full rounded-lg' />
                  <Skeleton className='h-64 w-full rounded-xl' />
                </div>
              }
            >
              {props.children}
            </Suspense>
          </GlobalHeaderActionsContext.Provider>
        </div>
      </div>
    </div>
  )
}
