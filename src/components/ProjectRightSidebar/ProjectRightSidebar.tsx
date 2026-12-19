import { lazy, Suspense, useEffect, useState } from 'react'
import { XIcon } from 'lucide-react'

import type {
  AppSettingsTab,
  ContentStudioSection,
  DebugSection,
} from '../../hooks/useHashRoute'
import { cn } from '../../lib/utils'
import { appPageDestinations } from '../AppPageHeader/AppPageHeader'
import { PanelTabList, PanelTabTrigger } from '../PanelTab/PanelTab'
import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
import { Tabs } from '../ui/tabs'
import {
  MIN_RIGHT_SIDEBAR_WIDTH,
  useProjectRightSidebarWidth,
} from './useProjectRightSidebarWidth/useProjectRightSidebarWidth'

const EmailPage = lazy(() =>
  import('../../pages/EmailPage/EmailPage').then((module) => ({
    default: module.EmailPage,
  })),
)
const GlobalBrowserPage = lazy(() =>
  import('../../pages/GlobalBrowserPage/GlobalBrowserPage').then((module) => ({
    default: module.GlobalBrowserPage,
  })),
)
const PersonalAssistantSidebar = lazy(() =>
  import('../PersonalAssistantSidebar/PersonalAssistantSidebar').then((module) => ({
    default: module.PersonalAssistantSidebar,
  })),
)
const PersonalAssistantPage = lazy(() =>
  import('../../pages/PersonalAssistantPage/PersonalAssistantPage').then((module) => ({
    default: module.PersonalAssistantPage,
  })),
)
const AppSettingsPage = lazy(() =>
  import('../../pages/AppSettingsPage/AppSettingsPage').then((module) => ({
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
  return match
})

function SidebarFallback() {
  return (
    <div className='flex h-full flex-col gap-3 bg-background p-4'>
      <Skeleton className='h-9 w-full rounded-lg' />
      <Skeleton className='h-48 w-full rounded-xl' />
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
  const [debugSection, setDebugSection] = useState<DebugSection>('terminal-processes')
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
            <Suspense fallback={<SidebarFallback />}>
              {activePage === 'email' ? (
                <EmailPage compact embedded />
              ) : activePage === 'browser' ? (
                <GlobalBrowserPage embedded />
              ) : activePage === 'personal-assistant' ? (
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
