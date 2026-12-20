import { FolderGit2Icon, MailIcon, SettingsIcon, SparklesIcon } from 'lucide-react'
import { preload } from 'swr'

import { cn } from '../../../../lib/utils'
import { readPhoneProjects } from '../gatewayApi/gatewayApi'
import { phoneHref, type PhoneMainTab } from '../phoneRoute/phoneRoute'
import { preloadPhoneEndpoint } from '../utils/phoneSwr/phoneSwr'

const MAIN_TABS = [
  {
    value: 'projects' as const,
    label: 'Projects',
    'aria-label': 'Projects',
    icon: <FolderGit2Icon />,
  },
  {
    value: 'personal' as const,
    label: 'Assistant',
    'aria-label': 'Personal Assistant',
    icon: <SparklesIcon />,
  },
  {
    value: 'email' as const,
    label: 'Email',
    'aria-label': 'Email',
    icon: <MailIcon />,
  },
  {
    value: 'settings' as const,
    label: 'Settings',
    'aria-label': 'Settings',
    icon: <SettingsIcon />,
  },
] as const

const routeForTab = (tab: PhoneMainTab): string =>
  tab === 'personal'
    ? phoneHref({ name: 'personal', tab: 'conversations' })
    : tab === 'email'
      ? phoneHref({ name: 'email' })
      : tab === 'settings'
        ? phoneHref({ name: 'settings' })
        : phoneHref({ name: 'projects' })

const preloadTab = (tab: PhoneMainTab): void => {
  if (tab === 'projects') void preload('/gateway/projects', readPhoneProjects)
  else if (tab === 'personal')
    preloadPhoneEndpoint({ scope: 'personal', path: '/api/agent-conversations' })
  else if (tab === 'email')
    preloadPhoneEndpoint({ scope: 'personal', path: '/api/email/accounts' })
}

/**
 * Floating tab bar anchored to the bottom of the PWA's main pages
 * (Projects, Personal Assistant, Email, Settings). The tabs are links, so the
 * active tab returns to its root page.
 */
export function PhoneBottomTabs(props: { active: PhoneMainTab }) {
  return (
    <nav
      aria-label='Main navigation'
      className='pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pt-2 pr-[max(env(safe-area-inset-right,0px),0.75rem)] pb-[max(env(safe-area-inset-bottom,0px),0.75rem)] pl-[max(env(safe-area-inset-left,0px),0.75rem)]'
    >
      <ul className='pointer-events-auto flex w-full max-w-sm gap-1 rounded-full border border-border/60 bg-card/90 p-1 shadow-lg backdrop-blur-xl'>
        {MAIN_TABS.map((tab) => {
          const active = tab.value === props.active
          return (
            <li key={tab.value} className='flex flex-1'>
              <a
                href={routeForTab(tab.value)}
                aria-label={tab['aria-label']}
                aria-current={active ? 'page' : undefined}
                onPointerDown={() => preloadTab(tab.value)}
                className={cn(
                  'flex h-12 flex-1 touch-manipulation flex-col items-center justify-center gap-1 rounded-full px-2 text-[11px] leading-none font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none [&_svg]:size-4',
                  active
                    ? 'bg-secondary text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.icon}
                {tab.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
