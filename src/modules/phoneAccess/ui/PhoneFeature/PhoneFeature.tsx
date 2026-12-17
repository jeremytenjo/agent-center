import useSWR from 'swr'
import { ChevronRight } from 'lucide-react'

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
      <main className='flex flex-col gap-4 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]'>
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
          <Skeleton className='h-24 rounded-xl' />
        ) : summary ? (
          <section className='flex flex-col gap-2 rounded-xl border bg-card px-4 py-3'>
            <div className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
              <StatusBadge status={summary.status} />
              {summary.taskProgress.total > 0 ? (
                <span>
                  {summary.taskProgress.verified}/{summary.taskProgress.total} tasks
                  verified
                </span>
              ) : null}
              {summary.blockerCount > 0 ? (
                <span>
                  {summary.blockerCount} blocker{summary.blockerCount === 1 ? '' : 's'}
                </span>
              ) : null}
            </div>
            {summary.description ? (
              <p className='text-sm text-pretty text-muted-foreground'>
                {summary.description}
              </p>
            ) : null}
            {!summary.approval.approved || summary.approval.stale ? (
              <p className='text-xs text-pretty text-warning'>
                The plan needs approval on your Mac.
              </p>
            ) : null}
          </section>
        ) : null}

        <section aria-label='Agents' className='flex flex-col gap-2'>
          <h2 className='px-1 text-sm font-medium'>Agents</h2>
          {!agents.data && !agents.error ? (
            <Skeleton className='h-14 rounded-xl' />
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
                  className='flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 py-3 active:bg-muted'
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
                  <span className='min-w-0 flex-1 truncate font-medium'>
                    {agent.name}
                  </span>
                  <ChevronRight className='size-4 shrink-0 text-muted-foreground' />
                </a>
              )
            })
          )}
        </section>

        <section aria-label='Tasks' className='flex flex-col gap-2'>
          <h2 className='px-1 text-sm font-medium'>Tasks</h2>
          {!tasks.data && !tasks.error ? (
            <Skeleton className='h-20 rounded-xl' />
          ) : (tasks.data?.tasks.length ?? 0) === 0 ? (
            <p className='px-1 text-sm text-muted-foreground'>No tasks planned yet.</p>
          ) : (
            <ul className='flex flex-col divide-y rounded-xl border bg-card'>
              {(tasks.data?.tasks ?? []).map((task) => (
                <li key={task.id} className='flex items-start gap-3 px-4 py-3'>
                  <span className='shrink-0 font-mono text-xs text-muted-foreground'>
                    {task.id}
                  </span>
                  <span className='min-w-0 flex-1 text-sm text-pretty'>{task.title}</span>
                  <TaskStatusBadge status={task.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  )
}
