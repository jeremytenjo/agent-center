import { PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { useApiResource } from '@agent-center/utils/api/useApiResource/useApiResource'
import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'
import { jobListResponseSchema, type JobSummary } from '../../../../schemas/job.schema'
import { ErrorState } from '../../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../../components/ui/alert'
import { Button } from '../../../../components/ui/button'
import { Card } from '../../../../components/ui/card'
import { Skeleton } from '../../../../components/ui/skeleton'
import { JobCard } from '../JobCard/JobCard'
import { JobDetail } from '../JobDetail/JobDetail'
import {
  addJob,
  removeJob,
  runJobNow,
  setJobOn,
  startNewJob,
} from '../utils/jobsApi/jobsApi'

const JOB_EVENTS = { types: ['jobs-changed', 'agent-conversations-changed'] }

type JobLike = Pick<JobSummary, 'id' | 'name' | 'habit'>

const seenOf = (job: JobLike) => ({
  name: job.name,
  ...(job.habit ? { habit: job.habit } : {}),
})

/**
 * Personal Assistant's Jobs panel: scheduled recurring work and global habits.
 * Adding one starts a Personal Assistant conversation that sets it up; its
 * switch pauses it.
 */
export function JobsPanel(props: {
  onOpenConversation?: (conversationId: string) => void
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const canManage = useHostCapability('jobs.manage')
  const { data, error, loading, refresh } = useApiResource({
    path: '/api/jobs',
    schema: jobListResponseSchema,
    events: JOB_EVENTS,
    pollMs: 30_000,
  })

  const act = async (run: () => Promise<void>) => {
    setBusy(true)
    setActionError(null)
    try {
      await run()
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const toggle = (job: JobLike, on: boolean) =>
    act(() => setJobOn({ id: job.id, on, seen: seenOf(job) }))

  if (openId)
    return (
      <JobDetail
        id={openId}
        busy={busy}
        canManage={canManage}
        error={actionError}
        onBack={() => {
          setActionError(null)
          setOpenId(null)
        }}
        onAdd={(job) =>
          act(() =>
            addJob({
              id: job.id,
              seen: seenOf(job),
              onOpenConversation: props.onOpenConversation,
            }),
          )
        }
        onToggle={toggle}
        onRun={(job, scheduleId) =>
          act(() =>
            runJobNow({
              id: job.id,
              scheduleId,
              onOpenConversation: props.onOpenConversation,
            }),
          )
        }
        onRemove={(job) =>
          act(async () => {
            await removeJob({ id: job.id })
            setOpenId(null)
          })
        }
        onOpenConversation={props.onOpenConversation}
      />
    )

  const jobs = data?.jobs ?? []
  return (
    <div className='@container mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 @[580px]:p-6'>
      <div className='flex flex-wrap items-start justify-between gap-4'>
        <div className='flex max-w-xl flex-col gap-1'>
          <h2 className='text-2xl font-semibold text-balance'>Jobs</h2>
          <p className='text-sm text-pretty text-muted-foreground'>
            Recurring work and habits run by your Personal Assistant across all projects.
            Add one and your assistant sets it up with you; switch it off and on whenever
            you like.
          </p>
        </div>
        {canManage ? (
          <Button
            variant='outline'
            onClick={() =>
              act(() => startNewJob({ onOpenConversation: props.onOpenConversation }))
            }
            disabled={busy}
          >
            <PlusIcon data-icon='inline-start' />
            New job
          </Button>
        ) : null}
      </div>
      {actionError ? <p className='text-sm text-destructive'>{actionError}</p> : null}
      {error ? <ErrorState message={error} onRetry={refresh} /> : null}
      {data?.errors.length ? (
        <Alert>
          <AlertTitle>Some custom jobs could not be read</AlertTitle>
          <AlertDescription>
            <ul className='flex flex-col gap-1'>
              {data.errors.map((item) => (
                <li key={item.file}>
                  {item.file}: {item.message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className='grid grid-cols-1 gap-4 @[580px]:grid-cols-2 @[920px]:grid-cols-3'>
        {loading && !data
          ? Array.from({ length: 6 }, (_, index) => (
              <Card
                key={index}
                role='status'
                aria-label='Loading job'
                className='gap-0 overflow-hidden py-0'
              >
                <div className='relative h-20 w-full shrink-0 bg-muted'>
                  <Skeleton className='size-full rounded-none' />
                  <div className='absolute -bottom-5 left-4 size-11 rounded-lg bg-card p-1 shadow-sm ring-1 ring-foreground/10'>
                    <Skeleton className='size-full rounded-md' />
                  </div>
                </div>
                <div className='flex flex-1 flex-col gap-2 px-4 pt-8 pb-4'>
                  <div className='flex items-center justify-between gap-3'>
                    <Skeleton className='h-5 w-36' />
                    <Skeleton className='h-5 w-9 shrink-0 rounded-full' />
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <Skeleton className='h-3.5 w-full' />
                    <Skeleton className='h-3.5 w-11/12' />
                    <Skeleton className='h-3.5 w-2/3' />
                  </div>
                  <div className='mt-auto flex items-center justify-between gap-2 border-t border-border pt-3'>
                    <Skeleton className='h-3.5 w-32' />
                  </div>
                </div>
              </Card>
            ))
          : jobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                busy={busy}
                onOpen={() => {
                  setActionError(null)
                  setOpenId(job.id)
                }}
                onToggle={(on) => toggle(job, on)}
                onRun={() =>
                  act(() =>
                    runJobNow({
                      id: job.id,
                      onOpenConversation: props.onOpenConversation,
                    }),
                  )
                }
              />
            ))}
      </div>
    </div>
  )
}
