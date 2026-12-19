import type { ReactNode } from 'react'
import { FolderGit2Icon, MailIcon, SettingsIcon, SparklesIcon } from 'lucide-react'

import { cn } from '../../lib/utils'
import { PageHeader } from '../PageHeader/PageHeader'

const destinations = [
  { id: 'projects', label: 'Projects', href: '#/projects', Icon: FolderGit2Icon },
  {
    id: 'personal-assistant',
    label: 'Personal Assistant',
    href: '#/personal-assistant',
    Icon: SparklesIcon,
  },
  { id: 'email', label: 'Email', href: '#/email', Icon: MailIcon },
  {
    id: 'settings',
    label: 'Settings',
    href: '#/settings/ai-providers',
    Icon: SettingsIcon,
  },
] as const

const pageHeadings = {
  projects: 'Agent Center',
  'personal-assistant': 'Personal Assistant',
  email: 'Email',
  settings: 'Agent Center settings',
} as const

/**
 * Shared top-level navigation header for global Agent Center pages
 * (Projects, Personal Assistant, Settings). Primary navigation stays on the
 * left beside the brand mark; page-specific actions stay on the right.
 */
export function AppPageHeader(props: {
  page: keyof typeof pageHeadings
  actions?: ReactNode
}) {
  return (
    <PageHeader
      title={
        <div className='flex min-w-0 flex-wrap items-center gap-3'>
          <a
            href='#/projects'
            className='inline-flex items-center gap-2.5 rounded-md text-base font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring'
          >
            <img
              src='/agent-center-logo.png'
              alt=''
              className='size-7 shrink-0 object-contain'
            />
            <span>Agent Center</span>
          </a>
          {props.page !== 'projects' ? (
            <h1 className='sr-only'>{pageHeadings[props.page]}</h1>
          ) : null}
          <span aria-hidden='true' className='h-5 w-px bg-border' />
          <nav aria-label='Agent Center pages' className='flex items-center gap-1'>
            {destinations.map(({ id, label, href, Icon }) => {
              const active = id === props.page
              return (
                <a
                  key={id}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  <Icon aria-hidden='true' className='size-4 shrink-0' />
                  <span>{label}</span>
                </a>
              )
            })}
          </nav>
        </div>
      }
      actions={props.actions}
    />
  )
}
