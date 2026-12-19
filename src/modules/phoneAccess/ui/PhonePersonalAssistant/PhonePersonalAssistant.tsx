import {
  BriefcaseIcon,
  ChevronRight,
  Loader2Icon,
  MessageSquareIcon,
  PlayIcon,
  PlusIcon,
  XIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'

import { GlassButton } from '../../../../../vendor/liquid-glass'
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
import { PhoneSectionTabs } from '../PhoneSectionTabs/PhoneSectionTabs'
import {
  PhoneSettleToast,
  PhoneSwipeToSettleRow,
} from '../PhoneSwipeToSettle/PhoneSwipeToSettle'
import { formatRelativeTime } from '../utils/phoneFormat/phoneFormat'
import { preloadPhoneEndpoint, usePhoneEvents } from '../utils/phoneSwr/phoneSwr'

type ConversationSummary = {
  id: string
  typeId: string
  title: string
  updatedAt: string
  unread?: boolean
  workingSince?: string
  archivedAt?: string
}

const updatedTime = (item: ConversationSummary): number => Date.parse(item.updatedAt) || 0

/** Personal Assistant on the phone: chat threads with swipe-to-settle + Jobs toggle and Run now. */
export function PhonePersonalAssistant(props: { tab: PersonalTab }) {
  const { connected } = usePhoneEvents({ scope: 'personal' })
  const conversations = useSWR<{ conversations: ConversationSummary[] }>(
    ['personal', '/api/agent-conversations'],
    ([, path]: [string, string]) =>
      apiGet<{ conversations: ConversationSummary[] }>({ path }),
    { refreshInterval: connected ? 0 : 3000, keepPreviousData: true },
  )
  const jobs = useSWR<JobListResponse>(
    props.tab === 'jobs' ? ['personal', '/api/jobs'] : null,
    ([, path]: [string, string]) => apiGet<JobListResponse>({ path }),
    { refreshInterval: connected ? 0 : 10_000, keepPreviousData: true },
  )
  const [startingChat, setStartingChat] = useState(false)
  const [busyJobId, setBusyJobId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [recentSettled, setRecentSettled] = useState<{
    id: string
    title: string
  } | null>(null)
  const [undoing, setUndoing] = useState(false)
  const toastTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    },
    [],
  )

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

  const settleConversation = async (id: string, title: string): Promise<void> => {
    setActionError(null)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    setRecentSettled({ id, title })
    toastTimer.current = window.setTimeout(() => setRecentSettled(null), 5000)
    const archivedAt = new Date().toISOString()
    try {
      await conversations.mutate(
        async (current) => {
          await apiPost({
            path: `/api/agent-conversations/${encodeURIComponent(id)}/inbox`,
            body: { action: 'archive' },
          })
          return current
            ? {
                conversations: current.conversations.map((item) =>
                  item.id === id ? { ...item, archivedAt } : item,
                ),
              }
            : current
        },
        {
          optimisticData: (current) =>
            current
              ? {
                  conversations: current.conversations.map((item) =>
                    item.id === id ? { ...item, archivedAt } : item,
                  ),
                }
              : { conversations: [] },
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      )
    } catch (reason) {
      setRecentSettled(null)
      setActionError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const undoSettle = async (): Promise<void> => {
    if (!recentSettled || undoing) return
    const target = recentSettled
    setUndoing(true)
    setActionError(null)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    try {
      await conversations.mutate(
        async (current) => {
          await apiPost({
            path: `/api/agent-conversations/${encodeURIComponent(target.id)}/inbox`,
            body: { action: 'unarchive' },
          })
          return current
            ? {
                conversations: current.conversations.map((item) =>
                  item.id === target.id ? { ...item, archivedAt: undefined } : item,
                ),
              }
            : current
        },
        {
          optimisticData: (current) =>
            current
              ? {
                  conversations: current.conversations.map((item) =>
                    item.id === target.id ? { ...item, archivedAt: undefined } : item,
                  ),
                }
              : { conversations: [] },
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      )
      setRecentSettled(null)
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setUndoing(false)
    }
  }

  const toggleJob = async (job: JobSummary, on: boolean): Promise<void> => {
    setBusyJobId(job.id)
    setActionError(null)
    const nextState: JobSummary['state'] = on ? 'on' : 'off'
    try {
      await jobs.mutate(
        async (current) => {
          await apiPost({
            path: `/api/jobs/${job.id}/on`,
            body: {
              on,
              name: job.name,
              ...(job.habit ? { habit: job.habit } : {}),
            },
          })
          return current
            ? {
                ...current,
                jobs: current.jobs.map((item) =>
                  item.id === job.id ? { ...item, state: nextState } : item,
                ),
              }
            : current
        },
        {
          optimisticData: (current) =>
            current
              ? {
                  ...current,
                  jobs: current.jobs.map((item) =>
                    item.id === job.id ? { ...item, state: nextState } : item,
                  ),
                }
              : { jobs: [], errors: [] },
          rollbackOnError: true,
          populateCache: true,
          revalidate: true,
        },
      )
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
    .filter((item) => item.typeId === PERSONAL_ASSISTANT_TYPE_ID && !item.archivedAt)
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
      <PhoneSectionTabs
        ariaLabel='Personal Assistant sections'
        value={props.tab}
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
            [0, 1, 2].map((index) => (
              <div
                key={index}
                className='flex flex-col gap-2.5 rounded-xl border bg-card p-3.5'
              >
                <div className='flex items-center justify-between gap-3'>
                  <div className='flex min-w-0 items-center gap-2.5'>
                    <Skeleton className='size-5 shrink-0 rounded-md' />
                    <Skeleton className='h-4 w-36' />
                  </div>
                  <Skeleton className='h-5 w-9 shrink-0 rounded-full' />
                </div>
                <div className='flex flex-col gap-1.5'>
                  <Skeleton className='h-3 w-full' />
                  <Skeleton className='h-3 w-4/5' />
                </div>
                <div className='flex items-center justify-between gap-2 pt-0.5'>
                  <Skeleton className='h-3 w-28' />
                  <Skeleton className='h-9 w-24 shrink-0 rounded-md' />
                </div>
              </div>
            ))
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
          [0, 1, 2].map((index) => (
            <div
              key={index}
              className='flex min-h-16 items-center gap-3 rounded-xl border bg-card px-4 py-3'
            >
              <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                <Skeleton className='h-4 w-3/5' />
                <Skeleton className='h-3 w-20' />
              </div>
              <Skeleton className='size-4 shrink-0 rounded-sm opacity-50' />
            </div>
          ))
        ) : items.length === 0 ? (
          <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
            No Personal Assistant conversations yet. Tap + to start chatting.
          </p>
        ) : (
          <ul
            role='list'
            aria-label='Personal Assistant conversations'
            className='phone-swipe-list flex flex-col gap-2.5'
          >
            {items.map((item) => {
              const title = item.title || 'Personal Assistant'
              return (
                <PhoneSwipeToSettleRow
                  key={item.id}
                  id={item.id}
                  label={title}
                  onSettle={(id) => void settleConversation(id, title)}
                >
                  <a
                    href={phoneHref({
                      name: 'personalConversation',
                      conversationId: item.id,
                    })}
                    onPointerDown={() =>
                      preloadPhoneEndpoint({
                        scope: 'personal',
                        path: `/api/agent-conversations/${encodeURIComponent(item.id)}`,
                      })
                    }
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
                        {title}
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
                </PhoneSwipeToSettleRow>
              )
            })}
          </ul>
        )}
      </main>
      <PhoneSettleToast
        settled={recentSettled}
        hasBottomTabs
        undoing={undoing}
        onUndo={() => void undoSettle()}
      />
    </div>
  )
}
