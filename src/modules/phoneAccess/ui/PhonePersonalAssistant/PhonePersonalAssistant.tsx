import {
  BriefcaseIcon,
  ChevronRight,
  Loader2Icon,
  MessageSquareIcon,
  PlayIcon,
  PlusIcon,
  XIcon,
} from 'lucide-react'
import { useState } from 'react'
import useSWR from 'swr'

import { GlassButton, GlassTabs } from '../../../../../vendor/liquid-glass'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { ErrorState } from '../../../../components/ui/Ui'
import { cn } from '../../../../lib/utils'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../../../schemas/agentType.schema'
import type { JobListResponse, JobSummary } from '../../../../schemas/job.schema'
import { apiGet, apiPost } from '../../../../utils/api'
import { jobRunLine } from '../../../jobs/ui/utils/jobRunLine/jobRunLine'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { phoneHref, type PersonalTab } from '../phoneRoute/phoneRoute'
import { formatRelativeTime } from '../utils/phoneFormat/phoneFormat'

type ConversationSummary = {
  id: string
  typeId: string
  title: string
  updatedAt: string
  unread?: boolean
  workingSince?: string
}

const updatedTime = (item: ConversationSummary): number => Date.parse(item.updatedAt) || 0

/** Personal Assistant on the phone: chat threads + Jobs toggle and Run now. */
export function PhonePersonalAssistant(props: { tab: PersonalTab }) {
  const conversations = useSWR<{ conversations: ConversationSummary[] }>(
    ['personal', '/api/agent-conversations'],
    ([, path]: [string, string]) =>
      apiGet<{ conversations: ConversationSummary[] }>({ path }),
    { refreshInterval: 3000 },
  )
  const jobs = useSWR<JobListResponse>(
    props.tab === 'jobs' ? ['personal', '/api/jobs'] : null,
    ([, path]: [string, string]) => apiGet<JobListResponse>({ path }),
    { refreshInterval: 10_000 },
  )
  const [startingChat, setStartingChat] = useState(false)
  const [busyJobId, setBusyJobId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const startChat = async (): Promise<void> => {
    setStartingChat(true)
    setActionError(null)
    try {
      const { conversation } = await apiPost<{ conversation: { id: string } }>({
        path: '/api/agent-conversations',
        body: { typeId: PERSONAL_ASSISTANT_TYPE_ID },
      })
      window.location.hash = phoneHref({
        name: 'personalConversation',
        conversationId: conversation.id,
      })
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setStartingChat(false)
    }
  }

  const toggleJob = async (job: JobSummary, on: boolean): Promise<void> => {
    setBusyJobId(job.id)
    setActionError(null)
    try {
      await apiPost({
        path: `/api/jobs/${job.id}/on`,
        body: {
          on,
          name: job.name,
          ...(job.habit ? { habit: job.habit } : {}),
        },
      })
      await jobs.mutate()
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusyJobId(null)
    }
  }

  const runJob = async (job: JobSummary): Promise<void> => {
    setBusyJobId(job.id)
    setActionError(null)
    try {
      const { conversationId } = await apiPost<{ conversationId: string }>({
        path: `/api/jobs/${job.id}/run`,
        body: {},
      })
      window.location.hash = phoneHref({
        name: 'personalConversation',
        conversationId,
      })
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusyJobId(null)
    }
  }

  const items = (conversations.data?.conversations ?? [])
    .filter((item) => item.typeId === PERSONAL_ASSISTANT_TYPE_ID)
    .sort((a, b) => updatedTime(b) - updatedTime(a))

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title='Personal Assistant'
        subtitle={props.tab === 'jobs' ? 'Scheduled & background jobs' : 'Conversations'}
        action={
          props.tab === 'conversations' ? (
            <GlassButton
              size='md'
              material='tinted'
              icon={
                startingChat ? (
                  <Loader2Icon className='motion-safe:animate-spin' />
                ) : (
                  <PlusIcon />
                )
              }
              aria-label='New Personal Assistant conversation'
              className='size-11 touch-manipulation !px-0 bg-primary text-primary-foreground'
              onClick={() => void startChat()}
              disabled={startingChat}
            />
          ) : undefined
        }
      />
      <div className='border-b border-border/60 bg-background/95 px-3 py-2 backdrop-blur-md'>
        <GlassTabs
          aria-label='Personal Assistant sections'
          size='lg'
          value={props.tab}
          className='w-full [&_[role=radio]]:h-10 [&_[role=radio]]:flex-1 [&_[role=radio]]:px-3 [&_[role=radio]]:text-[13px] [&_[role=radio]]:touch-manipulation'
          options={[
            {
              value: 'conversations',
              label: 'Chat',
              icon: <MessageSquareIcon />,
            },
            {
              value: 'jobs',
              label: 'Jobs',
              icon: <BriefcaseIcon />,
            },
          ]}
          onValueChange={(value) => {
            window.location.hash = phoneHref({ name: 'personal', tab: value })
          }}
        />
      </div>
      <main className='flex flex-col gap-2.5 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
        {actionError ? (
          <div
            role='alert'
            className='flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-xs text-pretty text-destructive'
          >
            <span className='min-w-0 flex-1'>{actionError}</span>
            <button
              type='button'
              aria-label='Dismiss error'
              onClick={() => setActionError(null)}
              className='-my-1 -mr-1 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-lg hover:bg-destructive/15'
            >
              <XIcon className='size-3.5' />
            </button>
          </div>
        ) : null}
        {props.tab === 'jobs' ? (
          jobs.error ? (
            <ErrorState
              message={
                jobs.error instanceof Error ? jobs.error.message : String(jobs.error)
              }
              onRetry={() => void jobs.mutate()}
            />
          ) : !jobs.data ? (
            [0, 1, 2].map((index) => <Skeleton key={index} className='h-24 rounded-xl' />)
          ) : jobs.data.jobs.length === 0 ? (
            <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
              No jobs configured yet. Set them up in Agent Center on your Mac.
            </p>
          ) : (
            jobs.data.jobs.map((job) => {
              const added = job.state !== 'add'
              const jobBusy = busyJobId === job.id
              return (
                <div
                  key={job.id}
                  className='flex flex-col gap-2.5 rounded-xl border bg-card p-3.5'
                >
                  <div className='flex items-center justify-between gap-3'>
                    <div className='flex min-w-0 items-center gap-2.5'>
                      <span aria-hidden='true' className='text-lg leading-none'>
                        {job.icon}
                      </span>
                      <span className='truncate text-[15px] font-medium'>{job.name}</span>
                    </div>
                    {added ? (
                      <Switch
                        checked={job.state === 'on' || job.state === 'settingUp'}
                        disabled={jobBusy}
                        onCheckedChange={(on) => void toggleJob(job, on)}
                        aria-label={`${job.name} enabled`}
                      />
                    ) : (
                      <Badge variant='outline' className='shrink-0'>
                        Set up on Mac
                      </Badge>
                    )}
                  </div>
                  <p className='line-clamp-2 text-xs text-pretty text-muted-foreground'>
                    {job.description}
                  </p>
                  <div className='flex items-center justify-between gap-2 pt-0.5'>
                    <span className='truncate text-xs text-muted-foreground'>
                      {jobRunLine({ job }).text}
                    </span>
                    {added && job.kind === 'scheduled' && job.state !== 'settingUp' ? (
                      <Button
                        size='sm'
                        variant='outline'
                        disabled={jobBusy}
                        className='min-h-9 shrink-0 touch-manipulation'
                        onClick={() => void runJob(job)}
                      >
                        {jobBusy ? (
                          <Loader2Icon
                            data-icon='inline-start'
                            className='motion-safe:animate-spin'
                          />
                        ) : (
                          <PlayIcon data-icon='inline-start' />
                        )}
                        {jobBusy ? 'Starting…' : 'Run now'}
                      </Button>
                    ) : null}
                  </div>
                </div>
              )
            })
          )
        ) : conversations.error ? (
          <ErrorState
            message={
              conversations.error instanceof Error
                ? conversations.error.message
                : String(conversations.error)
            }
            onRetry={() => void conversations.mutate()}
          />
        ) : !conversations.data ? (
          [0, 1, 2].map((index) => <Skeleton key={index} className='h-16 rounded-xl' />)
        ) : items.length === 0 ? (
          <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
            No Personal Assistant conversations yet. Tap + to start chatting.
          </p>
        ) : (
          items.map((item) => (
            <a
              key={item.id}
              href={phoneHref({
                name: 'personalConversation',
                conversationId: item.id,
              })}
              className='flex min-h-16 touch-manipulation items-center gap-3 rounded-xl border bg-card px-4 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            >
              {item.workingSince ? (
                <span
                  aria-label='Working'
                  className='size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse'
                />
              ) : item.unread ? (
                <span
                  aria-label='Unread'
                  className='size-2 shrink-0 rounded-full bg-info'
                />
              ) : null}
              <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                <span
                  className={cn(
                    'truncate text-[15px]',
                    item.unread ? 'font-semibold' : 'font-medium',
                  )}
                >
                  {item.title}
                </span>
                <span className='text-xs text-muted-foreground'>
                  {item.workingSince
                    ? 'Working…'
                    : formatRelativeTime({ iso: item.updatedAt }).label}
                </span>
              </span>
              <ChevronRight
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground'
              />
            </a>
          ))
        )}
      </main>
    </div>
  )
}
