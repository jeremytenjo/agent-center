import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useSWRConfig } from 'swr'
import { FolderGit2Icon, MailIcon, SettingsIcon, SparklesIcon } from 'lucide-react'

import { NotificationPopover } from '../NotificationPopover/NotificationPopover'
import {
  PhoneHeaderSlotProvider,
  PhoneHeaderSlotTarget,
  useHeightRef,
  usePhoneHeaderHeight,
  usePhoneHeaderRef,
} from './PhoneHeaderSlot'
import { PHONE_FLOATING_BAR } from './phoneInsets'
import { Tabs, TabsList, TabsTrigger } from '../../../components/ui/tabs'
import { globalPageHref } from '../../../utils/host/host/gatewayScope'
import { useVisualViewport } from '../../../utils/host/host/useVisualViewport'
import { requestOpenNotification } from '../../../utils/navigation/openNotificationEvent/openNotificationEvent'
import { cn } from 'cn'
import { usePhoneConnected } from '../../../modules/phoneAccess/ui/phonePwaState/phonePwaState'
import { usePhoneWakeLock } from '../../../modules/phoneAccess/ui/phoneWakeLock/phoneWakeLock'
import {
  useEmailUnreadCount,
  type EmailUnreadCount,
} from '../../../modules/email/ui/useEmailUnreadCount/useEmailUnreadCount'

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
export function PhoneLayout(props: PhoneLayoutProps) {
  return (
    <PhoneHeaderSlotProvider>
      <PhoneFrame {...props} />
    </PhoneHeaderSlotProvider>
  )
}

type PhoneLayoutProps = {
  tab: PhoneMainTab
  /** A conversation fills the screen; its own header leads back. */
  hideNavigation?: boolean
  /**
   * Hides the bottom bar (an open email thread). The page keeps the home
   * indicator clear itself, through `--phone-bottom-inset`, so it can draw
   * its own floating bar down to the screen's edge.
   */
  hideBottomBar?: boolean
  children: ReactNode
}

function PhoneFrame(props: PhoneLayoutProps) {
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
  const navHidden = Boolean(props.hideNavigation || props.hideBottomBar)
  const showNav = !navHidden && !viewport.keyboardOpen
  const headerHeight = usePhoneHeaderHeight()
  const [navHeight, setNavHeight] = useState<number | null>(null)
  const navRef = useHeightRef(setNavHeight)
  const emailUnread = useEmailUnreadCount()
  const insets = {
    // Without a header (a full-screen conversation) the page clears the status bar.
    '--phone-top-inset':
      headerHeight === null ? 'env(safe-area-inset-top, 0px)' : `${headerHeight}px`,
    '--phone-bottom-inset':
      showNav && navHeight !== null
        ? `${navHeight}px`
        : props.hideBottomBar && !viewport.keyboardOpen
          ? 'env(safe-area-inset-bottom, 0px)'
          : '0px',
  } as CSSProperties
  return (
    <div
      data-phone-root
      style={{ ...viewport.style, ...insets }}
      className={cn(
        'relative flex h-dvh min-h-0 flex-col overflow-hidden bg-background pr-[env(safe-area-inset-right,0px)] pl-[env(safe-area-inset-left,0px)] text-foreground',
        props.hideNavigation &&
          !viewport.keyboardOpen &&
          'pb-[env(safe-area-inset-bottom,0px)]',
      )}
    >
      {/* The area between the floating bars, where popovers fit. */}
      <div
        aria-hidden='true'
        data-phone-visible-area
        className='pointer-events-none absolute inset-x-0 top-(--phone-top-inset) bottom-(--phone-bottom-inset)'
      />
      {!connected ? (
        <div
          role='status'
          className='absolute inset-x-0 top-(--phone-top-inset) z-30 border-b border-border bg-warning/10 px-4 py-2 text-xs text-warning backdrop-blur-xl'
        >
          Can’t reach your Mac. Check that Tailscale is connected, then reopen the app.
          Showing saved data for now.
        </div>
      ) : null}
      <div
        data-phone-content
        className={cn(
          'flex min-h-0 flex-1 flex-col pt-(--phone-top-inset) pb-(--phone-bottom-inset)',
          // An email thread stays mounted behind its chat and still marks itself as a scroller.
          !props.hideNavigation && 'has-data-phone-scroll-under:py-0',
        )}
      >
        {props.children}
      </div>
      {!showNav ? null : (
        <nav
          ref={navRef}
          aria-label='Main navigation'
          className={cn(
            'absolute inset-x-0 bottom-0 z-30 border-t border-border/60 px-2 pt-1 pb-[max(env(safe-area-inset-bottom,0px),0.25rem)]',
            PHONE_FLOATING_BAR,
          )}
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
                    <span className='relative flex'>
                      {item.icon}
                      {item.tab === 'email' ? <UnreadBadge unread={emailUnread} /> : null}
                    </span>
                    {item.label}
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>
      )}
    </div>
  )
}

/** The unread count on a bottom bar icon, hidden at zero. */
function UnreadBadge(props: { unread: EmailUnreadCount }) {
  const { count, more } = props.unread
  if (count === 0) return null
  const label = `${count}${more ? '+' : ''}`
  return (
    <span
      aria-label={`${label} unread`}
      className='absolute -top-1.5 left-3 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums'
    >
      {label}
    </span>
  )
}

/** The bell is hidden while the person checks whether they miss it; set to true to bring it back. */
const SHOW_PHONE_NOTIFICATIONS_BELL = false

/**
 * Top header bar shared by mobile pages: page title on the left; on the right,
 * the page's own actions (`PhoneHeaderActions`) and the notifications bell.
 * A screen's sections (`PhoneSections`) go in as children, so they float with
 * the header and the page shows through both.
 */
export function PhoneHeader(props: { title: string; children?: ReactNode }) {
  const ref = usePhoneHeaderRef()
  return (
    <header
      ref={ref}
      className={cn(
        // Floats over the page, below the status bar and the blur iOS draws under it.
        'absolute inset-x-0 top-0 z-30 flex flex-col pt-[calc(env(safe-area-inset-top,0px)+1.5rem)]',
        PHONE_FLOATING_BAR,
      )}
    >
      <div className='flex items-center justify-between gap-3 px-4 pb-2'>
        <h1 className='min-w-0 truncate text-xl font-semibold tracking-tight text-balance'>
          {props.title}
        </h1>
        <div className='flex shrink-0 items-center gap-0.5'>
          <PhoneHeaderSlotTarget />
          {SHOW_PHONE_NOTIFICATIONS_BELL && (
            <NotificationPopover
              scope={{ kind: 'global' }}
              placement='phone'
              onOpen={requestOpenNotification}
            />
          )}
        </div>
      </div>
      {props.children}
    </header>
  )
}

/** Sections of one screen (a project's panels, or Assistant's Chat/Jobs), as a segmented control inside `PhoneHeader`. */
export function PhoneSections<T extends string>(props: {
  label: string
  value: T
  sections: readonly { value: T; label: string; icon?: ReactNode }[]
  onValueChange: (value: T) => void
}) {
  const scrollable = props.sections.length > 3
  return (
    <div className='shrink-0 px-3 pb-2'>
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
