import {
  BriefcaseIcon,
  ChevronRight,
  MessageSquareIcon,
  PlayIcon,
  PlusIcon,
} from 'lucide-react'
import { useState } from 'react'
import useSWR from 'swr'

import { GlassButton, GlassTabs } from '../../../../../vendor/liquid-glass'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { ErrorState } from '../../../../components/ui/Ui'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../../../schemas/agentType.schema'
import type { JobListResponse, JobSummary } from '../../../../schemas/job.schema'
import { apiGet, apiPost } from '../../../../utils/api'
import { jobRunLine } from '../../../jobs/ui/utils/jobRunLine/jobRunLine'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { phoneHref, type PersonalTab } from '../phoneRoute/phoneRoute'

type ConversationSummary = {
  id: string
  typeId: string
  title: string
  updatedAt: string
  unread?: boolean
  workingSince?: string
}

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
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const startChat = async (): Promise<void> => {
    setBusy(true)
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
      setBusy(false)
    }
  }

  const toggleJob = async (job: JobSummary, on: boolean): Promise<void> => {
    setBusy(true)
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
      setBusy(false)
    }
  }

  const runJob = async (job: JobSummary): Promise<void> => {
    setBusy(true)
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
      setBusy(false)
    }
  }

  const items = (conversations.data?.conversations ?? []).filter(
    (item) => item.typeId === PERSONAL_ASSISTANT_TYPE_ID,
  )

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title='Personal Assistant'
        action={
          props.tab === 'conversations' ? (
            <GlassButton
              size='sm'
              material='tinted'
              icon={<PlusIcon />}
              iconPosition='start'
              className='bg-primary text-primary-foreground'
              onClick={() => void startChat()}
              disabled={busy}
            >
              New
            </GlassButton>
          ) : undefined
        }
      />
      <div className='border-b border-border px-3 py-2'>
        <GlassTabs
          aria-label='Personal Assistant sections'
          size='sm'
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
      </div>
      <main className='flex flex-col gap-2 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)]'>
        {actionError ? <p className='text-sm text-destructive'>{actionError}</p> : null}
        {props.tab === 'jobs' ? (
          jobs.error ? (
            <ErrorState
              message={
                jobs.error instanceof Error ? jobs.error.message : String(jobs.error)
              }
              onRetry={() => void jobs.mutate()}
            />
          ) : !jobs.data ? (
            [0, 1, 2].map((index) => <Skeleton key={index} className='h-20 rounded-xl' />)
          ) : (
            jobs.data.jobs.map((job) => {
              const added = job.state !== 'add'
              return (
                <div
                  key={job.id}
                  className='flex flex-col gap-2 rounded-xl border bg-card p-3'
                >
                  <div className='flex items-center justify-between gap-2'>
                    <div className='flex min-w-0 items-center gap-2'>
                      <span aria-hidden='true' className='text-lg'>
                        {job.icon}
                      </span>
                      <span className='truncate font-medium'>{job.name}</span>
                    </div>
                    {added ? (
                      <Switch
                        checked={job.state === 'on' || job.state === 'settingUp'}
                        disabled={busy}
                        onCheckedChange={(on) => void toggleJob(job, on)}
                        aria-label={`${job.name} on`}
                      />
                    ) : (
                      <Badge variant='outline'>Set up on Mac</Badge>
                    )}
                  </div>
                  <p className='line-clamp-2 text-xs text-muted-foreground'>
                    {job.description}
                  </p>
                  <div className='flex items-center justify-between gap-2 pt-1'>
                    <span className='truncate text-xs text-muted-foreground'>
                      {jobRunLine({ job }).text}
                    </span>
                    {added && job.kind === 'scheduled' && job.state !== 'settingUp' ? (
                      <Button
                        size='sm'
                        variant='outline'
                        disabled={busy}
                        onClick={() => void runJob(job)}
                      >
                        <PlayIcon data-icon='inline-start' />
                        Run now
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
          [0, 1, 2].map((index) => <Skeleton key={index} className='h-14 rounded-xl' />)
        ) : items.length === 0 ? (
          <p className='p-6 text-center text-sm text-pretty text-muted-foreground'>
            No Personal Assistant conversations yet. Tap New to start chatting.
          </p>
        ) : (
          items.map((item) => (
            <a
              key={item.id}
              href={phoneHref({
                name: 'personalConversation',
                conversationId: item.id,
              })}
              className='flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 py-3 active:bg-muted'
            >
              <span className='min-w-0 flex-1 truncate font-medium'>{item.title}</span>
              {item.workingSince ? (
                <Badge variant='secondary'>Working</Badge>
              ) : item.unread ? (
                <Badge>New</Badge>
              ) : null}
              <ChevronRight className='size-4 text-muted-foreground' />
            </a>
          ))
        )}
      </main>
    </div>
  )
}
