import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

import { AgentRailRevealHandle } from '../../../modules/conversations/ui/AgentRailRevealHandle/AgentRailRevealHandle'
import { AppPageHeader, type AppPage } from '../AppPageHeader/AppPageHeader'
import { PersonalAssistantSidebar } from '../../../modules/conversations/ui/PersonalAssistantSidebar/PersonalAssistantSidebar'
import { PhoneGlobalShell } from '../PhoneLayout/PhoneGlobalShell'
import { usePhoneLayout } from '../../../utils/host/host/usePhoneLayout'
import { Skeleton } from '../../../components/ui/skeleton'
import {
  openAgentRail,
  useAgentRailOpen,
} from '../../../modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { useAgentCenterBrowserLinks } from '../../../utils/navigation/useAgentCenterBrowserLinks/useAgentCenterBrowserLinks'
import { openGlobalBrowser } from '../../../modules/workspace/lib/workspaceBrowser/workspaceBrowser'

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

function GlobalPageFallback(props: { page: AppPage }) {
  if (props.page === 'email') {
    return (
      <div
        role='status'
        aria-label='Loading email'
        className='flex min-h-0 flex-1 bg-background'
      >
        <div className='flex w-80 shrink-0 flex-col border-r border-border'>
          <div className='shrink-0 border-b border-border p-3'>
            <Skeleton className='h-8 w-full rounded-md' />
          </div>
          <div className='flex flex-1 flex-col'>
            {[0, 1, 2, 3, 4].map((item) => (
              <div
                key={item}
                className='flex flex-col gap-1.5 border-b border-border/60 px-3 py-3'
              >
                <div className='flex items-center justify-between gap-2'>
                  <Skeleton className='h-3.5 w-32' />
                  <Skeleton className='h-3 w-10' />
                </div>
                <Skeleton className='h-3.5 w-5/6' />
                <Skeleton className='h-3 w-2/3' />
              </div>
            ))}
          </div>
        </div>
        <div className='flex min-h-0 min-w-0 flex-1 flex-col gap-4 p-6'>
          <Skeleton className='h-6 w-2/3 max-w-lg' />
          <Skeleton className='h-4 w-48' />
          <Skeleton className='min-h-0 w-full flex-1 rounded-xl' />
        </div>
      </div>
    )
  }

  if (props.page === 'browser') {
    return (
      <div
        role='status'
        aria-label='Loading browser'
        className='flex min-h-0 flex-1 flex-col bg-background'
      >
        <div className='flex h-9 shrink-0 items-center gap-2 border-b border-border px-3'>
          <Skeleton className='h-5 w-28 rounded-md' />
          <Skeleton className='h-5 w-24 rounded-md' />
        </div>
        <div className='flex h-10 shrink-0 items-center gap-2 border-b border-border px-3'>
          <Skeleton className='size-6 rounded-md' />
          <Skeleton className='size-6 rounded-md' />
          <Skeleton className='h-7 flex-1 rounded-md' />
        </div>
        <div className='min-h-0 flex-1 p-3'>
          <Skeleton className='size-full rounded-lg' />
        </div>
      </div>
    )
  }

  if (props.page === 'projects') {
    return (
      <div
        role='status'
        aria-label='Loading projects'
        className='flex min-h-0 flex-1 flex-col gap-6 overflow-hidden bg-background p-6'
      >
        <div className='flex shrink-0 items-center justify-between gap-4'>
          <div className='flex flex-col gap-2'>
            <Skeleton className='h-6 w-40' />
            <Skeleton className='h-3.5 w-64 max-w-full' />
          </div>
          <Skeleton className='h-9 w-28 rounded-md' />
        </div>
        <div className='grid gap-4 sm:grid-cols-2 lg:grid-cols-3'>
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div
              key={item}
              className='flex flex-col gap-3 rounded-xl border border-border p-4'
            >
              <div className='flex items-center justify-between gap-2'>
                <Skeleton className='h-4 w-32' />
                <Skeleton className='h-5 w-16 rounded-full' />
              </div>
              <Skeleton className='h-3.5 w-full' />
              <Skeleton className='h-3 w-2/3' />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (props.page === 'personal-assistant') {
    return (
      <div
        role='status'
        aria-label='Loading personal assistant'
        className='flex min-h-0 flex-1 flex-col bg-background'
      >
        <div className='flex shrink-0 items-center gap-2 border-b border-border px-6 py-2.5'>
          <Skeleton className='h-7 w-20 rounded-md' />
          <Skeleton className='h-7 w-20 rounded-md' />
        </div>
        <div className='flex min-h-0 flex-1 flex-col gap-4 p-6'>
          <div className='flex min-h-0 flex-1 flex-col gap-4'>
            <div className='flex justify-end'>
              <Skeleton className='h-12 w-2/3 max-w-md rounded-2xl' />
            </div>
            <div className='flex flex-col gap-2'>
              <Skeleton className='h-4 w-4/5 max-w-xl' />
              <Skeleton className='h-4 w-3/4 max-w-lg' />
              <Skeleton className='h-4 w-1/2 max-w-md' />
            </div>
          </div>
          <Skeleton className='h-24 w-full shrink-0 rounded-xl' />
        </div>
      </div>
    )
  }

  return (
    <div
      role='status'
      aria-label='Loading settings'
      className='flex min-h-0 flex-1 flex-col gap-6 overflow-hidden bg-background p-6'
    >
      <div className='flex shrink-0 flex-wrap items-center gap-2 border-b border-border pb-3'>
        {[0, 1, 2, 3].map((item) => (
          <Skeleton key={item} className='h-8 w-28 rounded-md' />
        ))}
      </div>
      <div className='flex flex-col gap-4'>
        {[0, 1].map((item) => (
          <div
            key={item}
            className='flex flex-col gap-3 rounded-xl border border-border p-5'
          >
            <Skeleton className='h-4 w-44' />
            <Skeleton className='h-3.5 w-3/4 max-w-xl' />
            <Skeleton className='h-20 w-full rounded-lg' />
          </div>
        ))}
      </div>
    </div>
  )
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
  /** Phone only: hides the header and the bottom navigation bar. */
  hideBars?: boolean
  children: ReactNode
}) {
  const agentsRail = useAgentRailOpen()
  useAgentCenterBrowserLinks({ open: openGlobalBrowser })
  const [headerActionsTarget, setHeaderActionsTarget] = useState<HTMLDivElement | null>(
    null,
  )

  useEffect(() => {
    if (props.conversationId) openAgentRail()
  }, [props.conversationId])
  const phone = usePhoneLayout()

  if (phone) return <PhoneGlobalShell {...props} />
  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      {agentsRail.open ? (
        <PersonalAssistantSidebar
          conversationId={props.conversationId}
          onSelectConversation={props.onSelectConversation}
          onClearConversation={props.onClearConversation}
        />
      ) : (
        <AgentRailRevealHandle />
      )}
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
            <Suspense fallback={<GlobalPageFallback page={props.page} />}>
              {props.children}
            </Suspense>
          </GlobalHeaderActionsContext.Provider>
        </div>
      </div>
    </div>
  )
}
