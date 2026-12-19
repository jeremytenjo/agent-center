import { FolderGit2Icon, MailIcon, SettingsIcon, SparklesIcon } from 'lucide-react'
import { preload } from 'swr'

import { GlassTabs } from '../../../../../vendor/liquid-glass'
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
 * Floating Liquid Glass tab bar anchored to the bottom of the PWA's main pages
 * (Projects, Personal Assistant, Email, Settings).
 */
export function PhoneBottomTabs(props: { active: PhoneMainTab }) {
  return (
    <nav
      aria-label='Main navigation'
      className='pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pt-2 pr-[max(env(safe-area-inset-right,0px),0.75rem)] pb-[max(env(safe-area-inset-bottom,0px),0.75rem)] pl-[max(env(safe-area-inset-left,0px),0.75rem)]'
    >
      <div
        className='pointer-events-auto w-full max-w-sm'
        onPointerDown={(event) => {
          const target = event.target instanceof Element ? event.target : null
          const option = target?.closest('[role=radio]')
          const label = option?.getAttribute('aria-label')
          if (label === 'Projects') preloadTab('projects')
          else if (label === 'Personal Assistant') preloadTab('personal')
          else if (label === 'Email') preloadTab('email')
        }}
        onClick={(event) => {
          const target = event.target instanceof Element ? event.target : null
          const activeOption = target?.closest('[role=radio][aria-checked="true"]')
          if (!activeOption) return
          const rootHref = routeForTab(props.active)
          if (window.location.hash !== rootHref) window.location.hash = rootHref
        }}
      >
        <GlassTabs
          aria-label='Main pages'
          options={MAIN_TABS}
          value={props.active}
          size='lg'
          className='w-full shadow-lg backdrop-blur-xl [&_[role=radio]]:h-12 [&_[role=radio]]:flex-1 [&_[role=radio]]:flex-col [&_[role=radio]]:gap-1 [&_[role=radio]]:px-2 [&_[role=radio]]:text-[11px] [&_[role=radio]]:leading-none [&_[role=radio]]:touch-manipulation'
          onValueChange={(value) => {
            window.location.hash = routeForTab(value)
          }}
        />
      </div>
    </nav>
  )
}
