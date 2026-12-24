import type { ReactNode } from 'react'
import { ArrowUpRightIcon, BotIcon, RefreshCwIcon, SettingsIcon } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { desktopBridge } from '../../../utils/host/host/host'
import {
  PhoneProjectShell,
  type PhoneProjectSection,
} from '../PhoneLayout/PhoneProjectShell'
import { useAgentCenterBrowserLinks } from '../../../utils/navigation/useAgentCenterBrowserLinks/useAgentCenterBrowserLinks'
import { openWorkspaceBrowser } from '../../../modules/workspace/lib/workspaceBrowser/workspaceBrowser'

export function AppShell(props: {
  children: ReactNode
  sidebar?: ReactNode
  headerStart?: ReactNode
  hideHeaderActions?: boolean
  mainAppUrl: string
  onProjects?: () => void
  onWorkspace?: () => void
  onHome: () => void
  onAgents: () => void
  onAgentSettings: () => void
  agentsOpen?: boolean
  onRefresh: () => void
  lastUpdated?: string | null
  /** On a phone: the project section the route belongs to (`phoneProjectSection`). */
  phone?: { section: PhoneProjectSection | null }
}) {
  useAgentCenterBrowserLinks({ open: openWorkspaceBrowser })
  if (props.phone)
    return (
      <PhoneProjectShell section={props.phone.section} rail={props.sidebar}>
        {props.children}
      </PhoneProjectShell>
    )
  return (
    <div
      className={
        desktopBridge()
          ? 'flex h-full min-h-0 overflow-hidden bg-background'
          : 'flex min-h-screen bg-background'
      }
    >
      {props.sidebar}
      <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto'>
        <header className='sticky top-0 z-20 border-b border-border bg-background/95'>
          <div className='mx-auto flex w-full max-w-[1440px] items-center justify-between gap-4 px-4 py-3 sm:px-5 lg:px-6'>
            {props.headerStart ?? (
              <button
                type='button'
                onClick={props.onHome}
                className='flex items-center gap-2.5 rounded-lg text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
              >
                <img
                  src='/agent-center-logo.png'
                  alt=''
                  aria-hidden='true'
                  className='size-6 shrink-0 object-contain'
                />
                <span>Agent Center</span>
              </button>
            )}
            {props.hideHeaderActions ? null : (
              <div className='flex items-center gap-3 text-xs text-muted-foreground sm:gap-4'>
                {desktopBridge() ? (
                  <Button variant='ghost' size='sm' onClick={props.onProjects}>
                    Projects
                  </Button>
                ) : null}
                {desktopBridge() ? (
                  <Button variant='outline' size='sm' onClick={props.onWorkspace}>
                    Workspace
                  </Button>
                ) : null}
                {desktopBridge() ? (
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() => void desktopBridge()?.chooseProject()}
                  >
                    Open project
                  </Button>
                ) : null}
                {props.lastUpdated ? (
                  <span className='hidden text-muted-foreground/70 md:inline'>
                    Updated {new Date(props.lastUpdated).toLocaleTimeString()}
                  </span>
                ) : null}
                <div className='inline-flex h-7 items-center overflow-hidden rounded-full bg-muted/60'>
                  <Button
                    variant='ghost'
                    size='sm'
                    className='h-7 rounded-none px-2.5 focus-visible:ring-inset'
                    onClick={props.onHome}
                  >
                    <BotIcon aria-hidden='true' className='size-3.5' />
                    Agent Center
                  </Button>
                  <span
                    aria-hidden='true'
                    className='mx-0.5 h-4 w-px shrink-0 bg-border'
                  />
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    className='size-7 rounded-none focus-visible:ring-inset'
                    onClick={props.onAgentSettings}
                    aria-label='AI provider settings'
                    title='AI provider settings'
                  >
                    <SettingsIcon aria-hidden='true' className='size-3.5' />
                  </Button>
                </div>
                <Button
                  variant='ghost'
                  size='icon-sm'
                  aria-label='Refresh'
                  title='Refresh'
                  onClick={props.onRefresh}
                >
                  <RefreshCwIcon aria-hidden='true' />
                </Button>
                {!desktopBridge() ? (
                  <Button
                    asChild
                    variant='ghost'
                    size='sm'
                    className='gap-1.5 pl-2.5 pr-2'
                    title='Open the main app in a new tab'
                  >
                    <a href={props.mainAppUrl} target='_blank' rel='noreferrer'>
                      Open App
                      <ArrowUpRightIcon aria-hidden='true' className='size-3.5' />
                    </a>
                  </Button>
                ) : null}
              </div>
            )}
          </div>
        </header>
        <main className='mx-auto min-w-0 w-full max-w-[1440px] flex-1 px-4 py-8 sm:px-5 lg:px-6 lg:py-10'>
          {props.children}
        </main>
      </div>
    </div>
  )
}
