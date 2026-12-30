import { SectionErrorBoundary } from '../../../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import { lazy, Suspense, useEffect, useState } from 'react'
import { XIcon } from 'lucide-react'
import { SWRConfig } from 'swr'

import type {
  AppSettingsTab,
  ContentStudioSection,
  DebugSection,
} from '../../routing/useHashRoute/useHashRoute'
import { cn } from 'cn'
import { appPageDestinations } from '../AppPageHeader/AppPageHeader'
import { desktopBridge } from '../../../utils/host/host/host'
import { PanelTabList, PanelTabTrigger } from '../../../components/ui/PanelTab/PanelTab'
import { Button } from '../../../components/ui/button'
import { Skeleton } from '../../../components/ui/skeleton'
import { Tabs } from '../../../components/ui/tabs'
import {
  MIN_RIGHT_SIDEBAR_WIDTH,
  useProjectRightSidebarWidth,
} from './useProjectRightSidebarWidth/useProjectRightSidebarWidth'

const EmailPage = lazy(() =>
  import('../../../pages/EmailPage/EmailPage').then((module) => ({
    default: module.EmailPage,
  })),
)
const GlobalBrowserPage = lazy(() =>
  import('../../../pages/GlobalBrowserPage/GlobalBrowserPage').then((module) => ({
    default: module.GlobalBrowserPage,
  })),
)
const PersonalAssistantSidebar = lazy(() =>
  import('../../../modules/conversations/ui/PersonalAssistantSidebar/PersonalAssistantSidebar').then(
    (module) => ({
      default: module.PersonalAssistantSidebar,
    }),
  ),
)
const PersonalAssistantPage = lazy(() =>
  import('../../../pages/PersonalAssistantPage/PersonalAssistantPage').then((module) => ({
    default: module.PersonalAssistantPage,
  })),
)
const AppSettingsPage = lazy(() =>
  import('../../../pages/AppSettingsPage/AppSettingsPage').then((module) => ({
    default: module.AppSettingsPage,
  })),
)

export type RightSidebarPage = 'email' | 'browser' | 'personal-assistant' | 'settings'

const RIGHT_SIDEBAR_ORDER: RightSidebarPage[] = [
  'email',
  'browser',
  'personal-assistant',
  'settings',
]

const RIGHT_SIDEBAR_DESTINATIONS = RIGHT_SIDEBAR_ORDER.map((id) => {
  const match = appPageDestinations.find((destination) => destination.id === id)
  if (!match) throw new Error(`Missing app page destination for ${id}`)
  return { ...match, id }
})

function SidebarFallback(props: { page: RightSidebarPage | null }) {
  if (props.page === 'personal-assistant') {
    return (
      <div
        role='status'
        aria-label='Loading personal assistant'
        className='flex min-h-0 flex-1 flex-col bg-background'
      >
        <div className='flex shrink-0 items-center gap-2 border-b border-border/70 px-3 py-1.5'>
          <Skeleton className='h-6 w-14 rounded-md' />
          <Skeleton className='h-6 w-14 rounded-md' />
        </div>
        <div className='flex min-h-0 flex-1 flex-col gap-3 p-3'>
          <div className='flex justify-end'>
            <Skeleton className='h-11 w-3/4 rounded-2xl' />
          </div>
          <div className='flex flex-col gap-2'>
            <Skeleton className='h-3.5 w-5/6' />
            <Skeleton className='h-3.5 w-3/4' />
            <Skeleton className='h-3.5 w-1/2' />
          </div>
        </div>
        <div className='shrink-0 p-3 pt-0'>
          <Skeleton className='h-20 w-full rounded-xl' />
        </div>
      </div>
    )
  }

  if (props.page === 'email') {
    return (
      <div
        role='status'
        aria-label='Loading email'
        className='flex min-h-0 flex-1 flex-col bg-background'
      >
        <div className='shrink-0 border-b border-border/70 p-3'>
          <Skeleton className='h-8 w-full rounded-md' />
        </div>
        <div className='flex flex-1 flex-col'>
          {[0, 1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className='flex flex-col gap-1.5 border-b border-border/60 px-3 py-2.5'
            >
              <div className='flex items-center justify-between gap-2'>
                <Skeleton className='h-3.5 w-28' />
                <Skeleton className='h-3 w-10' />
              </div>
              <Skeleton className='h-3.5 w-5/6' />
              <Skeleton className='h-3 w-2/3' />
            </div>
          ))}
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
        <div className='flex h-9 shrink-0 items-center gap-2 border-b border-border/70 px-3'>
          <Skeleton className='h-5 w-24 rounded-md' />
          <Skeleton className='h-5 w-20 rounded-md' />
        </div>
        <div className='flex h-9 shrink-0 items-center gap-2 border-b border-border/70 px-3'>
          <Skeleton className='size-5 rounded-md' />
          <Skeleton className='h-6 flex-1 rounded-md' />
        </div>
        <div className='min-h-0 flex-1 p-2'>
          <Skeleton className='size-full rounded-lg' />
        </div>
      </div>
    )
  }

  return (
    <div
      role='status'
      aria-label='Loading settings'
      className='flex min-h-0 flex-1 flex-col gap-3 overflow-hidden bg-background p-3'
    >
      <div className='flex shrink-0 flex-wrap gap-1.5 border-b border-border/70 pb-2.5'>
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className='h-7 w-20 rounded-md' />
        ))}
      </div>
      <div className='flex flex-col gap-3'>
        {[0, 1].map((item) => (
          <div
            key={item}
            className='flex flex-col gap-2.5 rounded-xl border border-border p-3'
          >
            <Skeleton className='h-4 w-32' />
            <Skeleton className='h-3.5 w-5/6' />
            <Skeleton className='h-16 w-full rounded-lg' />
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Icon-only right rail inside a project window for reaching the root pages
 * (Email, Browser, Personal Assistant, and Settings). Clicking an icon opens
 * a resizable sidebar panel to the left of the rail; clicking the active icon
 * again closes it.
 */
export function ProjectRightSidebar() {
  const [activePage, setActivePage] = useState<RightSidebarPage | null>(null)
  const [paTab, setPaTab] = useState<'chat' | 'jobs'>('chat')
  const [paConversationId, setPaConversationId] = useState<string | undefined>(undefined)
  const [settingsTab, setSettingsTab] = useState<AppSettingsTab>('ai-providers')
  const [debugSection, setDebugSection] = useState<DebugSection>('overview')
  const [contentStudioSection, setContentStudioSection] =
    useState<ContentStudioSection>('social-accounts')
  const [agentTypeId, setAgentTypeId] = useState<string | null>(null)

  const { width, maxWidth, startResize, resizeWithKeyboard } =
    useProjectRightSidebarWidth()

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('workspace-preview-update'))
    })
    return () => cancelAnimationFrame(frame)
  }, [activePage, width])

  useEffect(() => {
    return desktopBridge()?.onPreviewFocusTab?.((request) => {
      if (request.tabId.startsWith('workspace-global-')) setActivePage('browser')
    })
  }, [])

  const activeDestination =
    RIGHT_SIDEBAR_DESTINATIONS.find((item) => item.id === activePage) ?? null

  const togglePage = (props: { page: RightSidebarPage }): void => {
    setActivePage((current) => (current === props.page ? null : props.page))
  }

  return (
    <div className='flex h-full min-h-0 shrink-0'>
      {activeDestination ? (
        <aside
          aria-label={activeDestination.label}
          style={{ width: `${width}px` }}
          className='relative flex h-full min-h-0 shrink-0 flex-col border-l border-border/70 bg-background'
        >
          <div
            role='separator'
            aria-orientation='vertical'
            aria-label='Resize the right sidebar'
            aria-valuemin={MIN_RIGHT_SIDEBAR_WIDTH}
            aria-valuemax={maxWidth}
            aria-valuenow={width}
            tabIndex={0}
            onPointerDown={startResize}
            onKeyDown={resizeWithKeyboard}
            title='Drag to resize the right sidebar'
            className='absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none'
          />

          <div className='flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 py-2'>
            <div className='flex min-w-0 items-center gap-2'>
              <activeDestination.Icon
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground'
              />
              <h2 className='truncate text-sm font-medium text-foreground'>
                {activeDestination.label}
              </h2>
            </div>
            <Button
              type='button'
              variant='ghost'
              size='icon-xs'
              aria-label='Close right sidebar'
              title='Close right sidebar'
              onClick={() => setActivePage(null)}
            >
              <XIcon />
            </Button>
          </div>

          <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
            <SectionErrorBoundary
              label={activeDestination.label}
              resetKey={activePage === 'personal-assistant' ? paTab : activePage}
            >
              <Suspense fallback={<SidebarFallback page={activePage} />}>
                {activePage === 'email' ? (
                  <EmailPage compact embedded />
                ) : activePage === 'browser' ? (
                  <GlobalBrowserPage embedded />
                ) : activePage === 'personal-assistant' ? (
                  <AssistantPanel
                    paTab={paTab}
                    setPaTab={setPaTab}
                    paConversationId={paConversationId}
                    setPaConversationId={setPaConversationId}
                  />
                ) : activePage === 'settings' ? (
                  <AppSettingsPage
                    tab={settingsTab}
                    section={debugSection}
                    contentStudioSection={contentStudioSection}
                    {...(agentTypeId ? { typeId: agentTypeId } : {})}
                    onTabChange={(tab) => {
                      setSettingsTab(tab)
                      setAgentTypeId(null)
                    }}
                    onDebugSectionChange={setDebugSection}
                    onContentStudioSectionChange={setContentStudioSection}
                    onSelectType={setAgentTypeId}
                  />
                ) : null}
              </Suspense>
            </SectionErrorBoundary>
          </div>
        </aside>
      ) : null}

      <nav
        aria-label='Root pages'
        className='flex h-full w-11 shrink-0 flex-col items-center gap-1 border-l border-border/70 bg-background py-2'
      >
        {RIGHT_SIDEBAR_DESTINATIONS.map(({ id, label, Icon }) => {
          const active = activePage === id
          return (
            <Button
              key={id}
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={label}
              aria-pressed={active}
              title={label}
              onClick={() => togglePage({ page: id })}
              className={cn(
                'relative text-muted-foreground hover:text-foreground',
                active && 'bg-muted text-foreground',
              )}
            >
              {active ? (
                <span
                  aria-hidden='true'
                  className='absolute inset-y-1.5 right-0 w-0.5 rounded-full bg-primary'
                />
              ) : null}
              <Icon aria-hidden='true' />
            </Button>
          )
        })}
      </nav>
    </div>
  )
}

function AssistantPanel({
  paTab,
  setPaTab,
  paConversationId,
  setPaConversationId,
}: {
  paTab: 'chat' | 'jobs'
  setPaTab: (value: 'chat' | 'jobs') => void
  paConversationId: string | undefined
  setPaConversationId: (value: string | undefined) => void
}) {
  return (
    <SWRConfig value={{ provider: () => new Map() }}>
      <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
        <div className='shrink-0 border-b border-border/70 px-3 py-1.5'>
          <Tabs
            value={paTab}
            onValueChange={(value) => {
              if (value === 'chat' || value === 'jobs') setPaTab(value)
            }}
          >
            <PanelTabList animated aria-label='Personal Assistant views'>
              <PanelTabTrigger value='chat' className='px-2.5'>
                Chat
              </PanelTabTrigger>
              <PanelTabTrigger value='jobs' className='px-2.5'>
                Jobs
              </PanelTabTrigger>
            </PanelTabList>
          </Tabs>
        </div>
        {paTab === 'chat' ? (
          <PersonalAssistantSidebar
            embedded
            conversationId={paConversationId}
            onSelectConversation={(id) => setPaConversationId(id)}
            onClearConversation={() => setPaConversationId(undefined)}
          />
        ) : (
          <PersonalAssistantPage
            tab='jobs'
            conversationId={paConversationId}
            onOpenConversation={(id) => {
              setPaConversationId(id)
              setPaTab('chat')
            }}
          />
        )}
      </div>
    </SWRConfig>
  )
}
