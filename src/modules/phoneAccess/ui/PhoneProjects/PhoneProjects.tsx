import useSWR from 'swr'
import { ChevronRight } from 'lucide-react'

import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { readPhoneProjects } from '../gatewayApi/gatewayApi'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneNotifications } from '../PhoneNotifications/PhoneNotifications'
import { phoneHref } from '../phoneRoute/phoneRoute'

/** Every registered project. Opening one starts its server when no window has it open. */
export function PhoneProjects() {
  const { data, error, mutate } = useSWR('/gateway/projects', readPhoneProjects)
  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader title='Projects' />
      <main className='flex flex-col gap-2 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]'>
        <PhoneNotifications />
        {error ? (
          <ErrorState
            message={error instanceof Error ? error.message : String(error)}
            onRetry={() => void mutate()}
          />
        ) : !data ? (
          [0, 1, 2].map((index) => <Skeleton key={index} className='h-14 rounded-xl' />)
        ) : data.projects.length === 0 ? (
          <p className='p-6 text-center text-sm text-pretty text-muted-foreground'>
            Add a project in Agent Center on your Mac to see it here.
          </p>
        ) : (
          data.projects.map((project) =>
            project.available ? (
              <a
                key={project.id}
                href={phoneHref({
                  name: 'project',
                  projectId: project.id,
                  tab: 'conversations',
                })}
                className='flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 py-3 active:bg-muted'
              >
                <span className='min-w-0 flex-1 truncate font-medium'>
                  {project.name}
                </span>
                <ChevronRight className='size-4 text-muted-foreground' />
              </a>
            ) : (
              <div
                key={project.id}
                className='flex min-h-14 items-center gap-3 rounded-xl border px-4 py-3 text-muted-foreground'
              >
                <span className='min-w-0 flex-1 truncate'>{project.name}</span>
                <span className='text-xs'>Not available</span>
              </div>
            ),
          )
        )}
      </main>
    </div>
  )
}
