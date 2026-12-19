import type { ReactNode } from 'react'
import {
  FolderGit2Icon,
  GlobeIcon,
  MailIcon,
  SettingsIcon,
  SparklesIcon,
} from 'lucide-react'

import { PageHeader } from '../PageHeader/PageHeader'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'

const destinations = [
  { id: 'projects', label: 'Projects', href: '#/projects', Icon: FolderGit2Icon },
  {
    id: 'personal-assistant',
    label: 'Personal Assistant',
    href: '#/personal-assistant',
    Icon: SparklesIcon,
  },
  { id: 'email', label: 'Email', href: '#/email', Icon: MailIcon },
  { id: 'browser', label: 'Browser', href: '#/browser', Icon: GlobeIcon },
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
  browser: 'Browser',
  settings: 'Agent Center settings',
} as const

export type AppPage = keyof typeof pageHeadings

/**
 * Shared top-level navigation header for global Agent Center pages
 * (Projects, Personal Assistant, Email, Settings). Primary navigation stays on
 * the left beside the brand mark; page-specific actions stay on the right.
 */
export function AppPageHeader(props: { page: AppPage; actions?: ReactNode }) {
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
          <nav aria-label='Agent Center pages'>
            <Tabs
              value={props.page}
              onValueChange={(value) => {
                const destination = destinations.find((item) => item.id === value)
                if (destination) window.location.hash = destination.href
              }}
            >
              <TabsList
                variant='pill'
                aria-label='Agent Center pages'
                className='gap-1 border-0 bg-transparent p-1'
              >
                {destinations.map(({ id, label, href, Icon }) => {
                  const active = id === props.page
                  return (
                    <TabsTrigger
                      key={id}
                      value={id}
                      asChild
                      className='h-auto flex-none rounded-lg px-2.5 py-1.5 font-normal group-data-[variant=pill]/tabs-list:focus-visible:border-transparent group-data-[variant=pill]/tabs-list:focus-visible:ring-0 data-active:font-medium'
                    >
                      <a href={href} aria-current={active ? 'page' : undefined}>
                        <Icon aria-hidden='true' className='size-4 shrink-0' />
                        <span>{label}</span>
                      </a>
                    </TabsTrigger>
                  )
                })}
              </TabsList>
            </Tabs>
          </nav>
        </div>
      }
      actions={props.actions}
    />
  )
}
