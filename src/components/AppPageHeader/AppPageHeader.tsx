import type { ReactNode } from 'react'
import { ArrowLeftIcon, PenLineIcon, SettingsIcon } from 'lucide-react'

import { PageHeader } from '../PageHeader/PageHeader'
import { Button } from '../ui/button'

const destinations = [
  { id: 'projects', label: 'Projects', href: '#/projects', Icon: ArrowLeftIcon },
  { id: 'studio', label: 'Content Studio', href: '#/content-studio', Icon: PenLineIcon },
  {
    id: 'settings',
    label: 'Settings',
    href: '#/settings/ai-providers',
    Icon: SettingsIcon,
  },
] as const

const titles = {
  projects: 'Agent Center',
  studio: 'Content Studio',
  settings: 'Agent Center settings',
}

export function AppPageHeader(props: { page: keyof typeof titles; actions?: ReactNode }) {
  return (
    <PageHeader
      title={
        <>
          <img
            src='/agent-center-logo.png'
            alt=''
            className='size-7 shrink-0 object-contain'
          />
          {props.page === 'projects' ? (
            <span>{titles.projects}</span>
          ) : (
            <h1>{titles[props.page]}</h1>
          )}
        </>
      }
      actions={
        <>
          <nav
            aria-label='Agent Center pages'
            className='flex min-w-0 flex-wrap items-center gap-2'
          >
            {destinations
              .filter(({ id }) => id !== props.page)
              .map(({ id, label, href, Icon }) => (
                <Button key={id} variant='outline' asChild>
                  <a href={href}>
                    <Icon data-icon='inline-start' />
                    {label}
                  </a>
                </Button>
              ))}
          </nav>
          {props.actions}
        </>
      }
    />
  )
}
