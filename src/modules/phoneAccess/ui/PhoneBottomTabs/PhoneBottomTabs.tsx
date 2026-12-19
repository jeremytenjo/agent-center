import { FolderGit2Icon, MailIcon, SettingsIcon, SparklesIcon } from 'lucide-react'

import { GlassTabs } from '../../../../../vendor/liquid-glass'
import { phoneHref, type PhoneMainTab } from '../phoneRoute/phoneRoute'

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

/**
 * Floating Liquid Glass tab bar anchored to the bottom of the PWA's main pages
 * (Projects, Personal Assistant, Email, Settings).
 */
export function PhoneBottomTabs(props: { active: PhoneMainTab }) {
  return (
    <nav
      aria-label='Main navigation'
      className='pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pt-2 pb-[max(env(safe-area-inset-bottom,0px),0.75rem)]'
    >
      <div className='pointer-events-auto max-w-full'>
        <GlassTabs
          aria-label='Main pages'
          options={MAIN_TABS}
          value={props.active}
          size='md'
          className='max-w-full shadow-lg [&_[role=radio]]:px-2.5 [&_[role=radio]]:text-xs'
          onValueChange={(value) => {
            window.location.hash = routeForTab(value)
          }}
        />
      </div>
    </nav>
  )
}
