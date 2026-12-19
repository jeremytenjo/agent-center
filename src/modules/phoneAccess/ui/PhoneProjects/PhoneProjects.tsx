import { useState } from 'react'
import useSWR from 'swr'
import { ChevronRight, FolderGit2, Search, X } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { phoneProjectLogoUrl, readPhoneProjects } from '../gatewayApi/gatewayApi'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneNotificationBell } from '../PhoneNotificationInbox/PhoneNotificationInbox'
import { PhoneNotifications } from '../PhoneNotifications/PhoneNotifications'
import { phoneHref } from '../phoneRoute/phoneRoute'
import { preloadPhoneEndpoint } from '../utils/phoneSwr/phoneSwr'

/** The project's logo, or a folder icon when it has none or it fails to load. */
function ProjectLogo(props: { projectId: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span
      aria-hidden='true'
      className='flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-secondary text-secondary-foreground'
    >
      {failed ? (
        <FolderGit2 className='size-4' />
      ) : (
        <img
          src={phoneProjectLogoUrl(props.projectId)}
          alt=''
          className='size-full object-contain'
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}

/** Every registered project. Opening one starts its server when no window has it open. */
export function PhoneProjects() {
  const { data, error, mutate } = useSWR('/gateway/projects', readPhoneProjects)
  const [query, setQuery] = useState('')
  const projects = data?.projects ?? []
  const showSearch = projects.length >= 6
  const normalized = query.trim().toLowerCase()
  const filtered = normalized
    ? projects.filter((project) => project.name.toLowerCase().includes(normalized))
    : projects

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title='Projects'
        {...(data ? { subtitle: `${projects.length} registered` } : {})}
        action={<PhoneNotificationBell />}
      />
      <main className='flex flex-col gap-2.5 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
        <PhoneNotifications variant='banner' />
        {showSearch ? (
          <div className='relative flex items-center'>
            <Search
              aria-hidden='true'
              className='pointer-events-none absolute left-3 size-4 text-muted-foreground'
            />
            <input
              type='search'
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder='Filter projects…'
              aria-label='Filter projects'
              className='h-11 w-full rounded-xl border bg-card pr-10 pl-9 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring/50 focus-visible:ring-2 focus-visible:ring-ring/25'
            />
            {query ? (
              <button
                type='button'
                aria-label='Clear filter'
                onClick={() => setQuery('')}
                className='absolute right-1 flex size-9 touch-manipulation items-center justify-center rounded-lg text-muted-foreground active:bg-muted'
              >
                <X className='size-4' />
              </button>
            ) : null}
          </div>
        ) : null}
        {error ? (
          <ErrorState
            message={error instanceof Error ? error.message : String(error)}
            onRetry={() => void mutate()}
          />
        ) : !data ? (
          [0, 1, 2].map((index) => (
            <div
              key={index}
              className='flex min-h-16 items-center gap-3 rounded-xl border bg-card px-3.5 py-3'
            >
              <Skeleton className='size-9 shrink-0 rounded-lg' />
              <Skeleton className='h-4 w-36' />
              <Skeleton className='ml-auto size-4 shrink-0 rounded-sm opacity-50' />
            </div>
          ))
        ) : projects.length === 0 ? (
          <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
            Add a project in Agent Center on your Mac to see it here.
          </p>
        ) : filtered.length === 0 ? (
          <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
            No projects match “{query.trim()}”.
          </p>
        ) : (
          filtered.map((project) =>
            project.available ? (
              <a
                key={project.id}
                href={phoneHref({
                  name: 'project',
                  projectId: project.id,
                  tab: 'conversations',
                })}
                onPointerDown={() =>
                  preloadPhoneEndpoint({
                    scope: project.id,
                    path: '/api/agent-conversations',
                  })
                }
                className='flex min-h-16 touch-manipulation items-center gap-3 rounded-xl border bg-card px-3.5 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              >
                <ProjectLogo projectId={project.id} />
                <span className='min-w-0 flex-1 truncate text-[15px] font-medium'>
                  {project.name}
                </span>
                <ChevronRight
                  aria-hidden='true'
                  className='size-4 shrink-0 text-muted-foreground'
                />
              </a>
            ) : (
              <div
                key={project.id}
                className='flex min-h-16 items-center gap-3 rounded-xl border border-dashed bg-card/50 px-3.5 py-3 text-muted-foreground'
              >
                <span
                  aria-hidden='true'
                  className='flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground/70'
                >
                  <FolderGit2 className='size-4' />
                </span>
                <span className='min-w-0 flex-1 truncate text-[15px]'>
                  {project.name}
                </span>
                <Badge variant='outline' className='shrink-0 text-[11px]'>
                  Offline
                </Badge>
              </div>
            ),
          )
        )}
      </main>
    </div>
  )
}
