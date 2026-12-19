import useSWR from 'swr'
import { AlertTriangle, ChevronRight } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Progress } from '../../../../components/ui/progress'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState, StatusBadge, TaskStatusBadge } from '../../../../components/ui/Ui'
import { apiGet } from '../../../../utils/api'
import type { PhoneFeatureSummary } from '../PhoneFeatures/PhoneFeatures'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { phoneHref } from '../phoneRoute/phoneRoute'

type FeatureAgent = {
  id: string
  name: string
  workingSince?: string
  lastError?: string
  lastAgentActivityAt?: string
  lastReadAt?: string
  archivedAt?: string
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * One feature on the phone, read-only: its status, its agents (each opens its
 * chat), and its tasks. Approvals, decisions and merges stay on the Mac.
 */
export function PhoneFeature(props: { projectId: string; featureId: string }) {
  const feature = encodeURIComponent(props.featureId)
  const summaries = useSWR([props.projectId, '/api/features'], ([, path]) =>
    apiGet<{ features: PhoneFeatureSummary[] }>({ path }),
  )
  const agents = useSWR(
    [props.projectId, `/api/features/${feature}/chat-agents`],
    ([, path]) => apiGet<{ agents: FeatureAgent[] }>({ path }),
    { refreshInterval: 4000 },
  )
  const tasks = useSWR(
    [props.projectId, `/api/features/${feature}/tasks`],
    ([, path]) =>
      apiGet<{ tasks: { id: string; title: string; status: string }[] }>({ path }),
    { refreshInterval: 10_000 },
  )
  const summary = summaries.data?.features.find((item) => item.id === props.featureId)
  const visibleAgents = (agents.data?.agents ?? []).filter((agent) => !agent.archivedAt)
  const error = summaries.error ?? agents.error ?? tasks.error
  const progressPercent =
    summary && summary.taskProgress.total > 0
      ? Math.round((summary.taskProgress.verified / summary.taskProgress.total) * 100)
      : 0

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader
        title={summary?.title ?? 'Feature'}
        subtitle='Feature'
        backHref={phoneHref({
          name: 'project',
          projectId: props.projectId,
          tab: 'features',
        })}
      />
      <main className='flex flex-col gap-4 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
        {error ? (
          <ErrorState
            message={messageOf(error)}
            onRetry={() => {
              void summaries.mutate()
              void agents.mutate()
              void tasks.mutate()
            }}
          />
        ) : null}
        {!summaries.data && !summaries.error ? (
          <section className='flex flex-col gap-2.5 rounded-xl border bg-card px-4 py-3.5'>
            <Skeleton className='h-5 w-20 rounded-full' />
            <div className='flex items-center gap-2.5'>
              <Skeleton className='h-1.5 flex-1 rounded-full' />
              <Skeleton className='h-3 w-16 shrink-0' />
            </div>
            <div className='flex flex-col gap-1.5'>
              <Skeleton className='h-3.5 w-full' />
              <Skeleton className='h-3.5 w-4/5' />
            </div>
          </section>
        ) : summary ? (
          <section className='flex flex-col gap-2.5 rounded-xl border bg-card px-4 py-3.5'>
            <div className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
              <StatusBadge status={summary.status} />
              {summary.blockerCount > 0 ? (
                <Badge variant='destructive'>
                  {summary.blockerCount} blocker{summary.blockerCount === 1 ? '' : 's'}
                </Badge>
              ) : null}
            </div>
            {summary.taskProgress.total > 0 ? (
              <div className='flex items-center gap-2.5'>
                <Progress value={progressPercent} className='h-1.5 flex-1' />
                <span className='shrink-0 text-xs tabular-nums text-muted-foreground'>
                  {summary.taskProgress.verified}/{summary.taskProgress.total} verified
                </span>
              </div>
            ) : null}
            {summary.description ? (
              <p className='text-sm text-pretty text-muted-foreground'>
                {summary.description}
              </p>
            ) : null}
            {!summary.approval.approved || summary.approval.stale ? (
              <p className='flex items-center gap-1.5 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-pretty text-warning'>
                <AlertTriangle aria-hidden='true' className='size-3.5 shrink-0' />
                The plan needs approval on your Mac.
              </p>
            ) : null}
          </section>
        ) : summaries.data ? (
          <p className='rounded-xl border bg-card p-4 text-sm text-muted-foreground'>
            This feature is no longer available in this project.
          </p>
        ) : null}

        <section aria-label='Agents' className='flex flex-col gap-2'>
          <h2 className='px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
            Agents
          </h2>
          {!agents.data && !agents.error ? (
            <div className='flex min-h-14 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3'>
              <Skeleton className='h-4 w-36' />
              <Skeleton className='size-4 shrink-0 rounded-sm opacity-50' />
            </div>
          ) : visibleAgents.length === 0 ? (
            <p className='px-1 text-sm text-pretty text-muted-foreground'>
              No agents yet. Start one from Agent Center on your Mac.
            </p>
          ) : (
            visibleAgents.map((agent) => {
              const unread = Boolean(
                agent.lastAgentActivityAt &&
                (!agent.lastReadAt || agent.lastReadAt < agent.lastAgentActivityAt),
              )
              return (
                <a
                  key={agent.id}
                  href={phoneHref({
                    name: 'featureAgent',
                    projectId: props.projectId,
                    featureId: props.featureId,
                    agentId: agent.id,
                  })}
                  className='flex min-h-14 touch-manipulation items-center gap-3 rounded-xl border bg-card px-4 py-3 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                >
                  {agent.workingSince ? (
                    <span
                      aria-label='Working'
                      className='size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse'
                    />
                  ) : agent.lastError ? (
                    <span
                      aria-label='Error'
                      className='size-2 shrink-0 rounded-full bg-destructive'
                    />
                  ) : unread ? (
                    <span
                      aria-label='Unread'
                      className='size-2 shrink-0 rounded-full bg-info'
                    />
                  ) : null}
                  <span className='min-w-0 flex-1 truncate text-[15px] font-medium'>
                    {agent.name}
                  </span>
                  <ChevronRight
                    aria-hidden='true'
                    className='size-4 shrink-0 text-muted-foreground'
                  />
                </a>
              )
            })
          )}
        </section>

        <section aria-label='Tasks' className='flex flex-col gap-2'>
          <h2 className='px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground'>
            Tasks
          </h2>
          {!tasks.data && !tasks.error ? (
            <div className='flex flex-col divide-y rounded-xl border bg-card'>
              {[0, 1, 2].map((index) => (
                <div key={index} className='flex flex-col gap-1.5 px-4 py-3'>
                  <div className='flex items-center justify-between gap-2'>
                    <Skeleton className='h-3 w-10' />
                    <Skeleton className='h-5 w-16 rounded-full' />
                  </div>
                  <Skeleton className='h-3.5 w-4/5' />
                </div>
              ))}
            </div>
          ) : (tasks.data?.tasks.length ?? 0) === 0 ? (
            <p className='px-1 text-sm text-muted-foreground'>No tasks planned yet.</p>
          ) : (
            <ul className='flex flex-col divide-y rounded-xl border bg-card'>
              {(tasks.data?.tasks ?? []).map((task) => (
                <li key={task.id} className='flex flex-col gap-1.5 px-4 py-3'>
                  <div className='flex items-center justify-between gap-2'>
                    <span className='font-mono text-xs text-muted-foreground'>
                      {task.id}
                    </span>
                    <TaskStatusBadge status={task.status} />
                  </div>
                  <span className='text-sm text-pretty'>{task.title}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  )
}
