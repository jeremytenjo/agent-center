import { useEffect, useRef, type ReactNode } from 'react'
import { useSWRConfig } from 'swr'
import { FolderGit2Icon, MailIcon, SettingsIcon, SparklesIcon } from 'lucide-react'

import { NotificationPopover } from '../NotificationPopover/NotificationPopover'
import { PhoneHeaderSlotProvider, PhoneHeaderSlotTarget } from './PhoneHeaderSlot'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'
import { globalPageHref } from '../../lib/host/gatewayScope'
import { useVisualViewport } from '../../lib/host/useVisualViewport'
import { requestOpenNotification } from '../../lib/openNotificationEvent'
import { cn } from '../../lib/utils'
import { usePhoneConnected, usePhoneWakeLock } from '../../modules/phoneAccess/ui'

export type PhoneMainTab = 'projects' | 'personal' | 'email' | 'settings'

const MAIN_TABS: { tab: PhoneMainTab; label: string; href: string; icon: ReactNode }[] = [
  { tab: 'projects', label: 'Projects', href: '#/projects', icon: <FolderGit2Icon /> },
  {
    tab: 'personal',
    label: 'Assistant',
    href: '#/personal-assistant',
    icon: <SparklesIcon />,
  },
  { tab: 'email', label: 'Email', href: '#/email', icon: <MailIcon /> },
  { tab: 'settings', label: 'Settings', href: '#/settings', icon: <SettingsIcon /> },
]

/**
 * The phone layout of the app: one screen at a time, with the main pages in a
 * bottom bar. The desktop shells switch to it on phones (`usePhoneLayout`);
 * the pages inside are the same ones the desktop app shows.
 */
export function PhoneLayout(props: {
  tab: PhoneMainTab
  /** A conversation fills the screen; its own header leads back. */
  hideNavigation?: boolean
  children: ReactNode
}) {
  useEffect(() => {
    document.documentElement.classList.add('phone-layout')
    return () => document.documentElement.classList.remove('phone-layout')
  }, [])
  // Keeps the composer above the on-screen keyboard, which iOS lays over the page.
  const viewport = useVisualViewport()
  const connected = usePhoneConnected()
  const wasConnected = useRef(connected)
  const { mutate } = useSWRConfig()
  useEffect(() => {
    if (!wasConnected.current && connected) void mutate(() => true)
    wasConnected.current = connected
  }, [connected, mutate])
  usePhoneWakeLock({ chatOpen: Boolean(props.hideNavigation) })
  const showNav = !props.hideNavigation && !viewport.keyboardOpen
  return (
    <PhoneHeaderSlotProvider>
      <div
        style={viewport.style}
        className={cn(
          'flex h-dvh min-h-0 flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top,0px)] pr-[env(safe-area-inset-right,0px)] pl-[env(safe-area-inset-left,0px)] text-foreground',
          props.hideNavigation &&
            !viewport.keyboardOpen &&
            'pb-[env(safe-area-inset-bottom,0px)]',
        )}
      >
        {!connected ? (
          <div
            role='status'
            className='shrink-0 border-b border-border bg-warning/10 px-4 py-2 text-xs text-warning'
          >
            Mac unavailable. Showing saved data when available.
          </div>
        ) : null}
        <div data-phone-content className='flex min-h-0 flex-1 flex-col'>
          {props.children}
        </div>
        {!showNav ? null : (
          <nav
            aria-label='Main navigation'
            className='shrink-0 border-t border-border bg-background px-2 pt-1 pb-[max(env(safe-area-inset-bottom,0px),0.25rem)]'
          >
            <ul className='flex gap-1'>
              {MAIN_TABS.map((item) => {
                const active = item.tab === props.tab
                return (
                  <li key={item.tab} className='flex flex-1'>
                    <a
                      href={globalPageHref(item.href)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex h-12 flex-1 touch-manipulation flex-col items-center justify-center gap-1 rounded-lg text-[11px] leading-none font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none [&_svg]:size-5',
                        active
                          ? 'text-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {item.icon}
                      {item.label}
                    </a>
                  </li>
                )
              })}
            </ul>
          </nav>
        )}
      </div>
    </PhoneHeaderSlotProvider>
  )
}

/**
 * Top header bar shared by mobile pages: page title on the left; on the right,
 * the page's own actions (`PhoneHeaderActions`) and the notifications bell.
 */
export function PhoneHeader(props: { title: string }) {
  return (
    <header className='relative flex shrink-0 items-center justify-between gap-3 px-4 pt-3 pb-1'>
      <h1 className='min-w-0 truncate text-xl font-semibold tracking-tight text-balance'>
        {props.title}
      </h1>
      <div className='flex shrink-0 items-center gap-0.5'>
        <PhoneHeaderSlotTarget />
        <NotificationPopover
          scope={{ kind: 'global' }}
          placement='phone'
          onOpen={requestOpenNotification}
        />
      </div>
    </header>
  )
}

/** Sections of one screen (a project's panels, or Assistant's Chat/Jobs), as a segmented control. */
export function PhoneSections<T extends string>(props: {
  label: string
  value: T
  sections: readonly { value: T; label: string; icon?: ReactNode }[]
  onValueChange: (value: T) => void
}) {
  const scrollable = props.sections.length > 3
  return (
    <div className='shrink-0 border-b border-border px-3 py-2'>
      <Tabs
        value={props.value}
        onValueChange={(value) => {
          const section = props.sections.find((candidate) => candidate.value === value)
          if (section) props.onValueChange(section.value)
        }}
      >
        <TabsList
          variant='pill'
          aria-label={props.label}
          className={cn(
            scrollable
              ? 'flex w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
              : 'w-full',
          )}
        >
          {props.sections.map((section) => (
            <TabsTrigger
              key={section.value}
              value={section.value}
              className={cn(
                'h-10 touch-manipulation px-3 text-[13px]',
                scrollable ? 'shrink-0 grow-0 whitespace-nowrap' : 'min-w-0 basis-0',
              )}
            >
              {section.icon}
              {section.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  )
}
