import { useState } from 'react'
import useSWR from 'swr'
import {
  ActivityIcon,
  CopyIcon,
  MessageCircleMoreIcon,
  RefreshCwIcon,
} from 'lucide-react'
import { apiGet } from '../../../../utils/api/api/api'
import { EmptyState, ErrorState } from '../../../../components/ui/Ui'
import { Button } from '../../../../components/ui/button'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Alert, AlertDescription } from '../../../../components/ui/alert'
import { debugViewSchema, type DebugSection } from '../../../../schemas/debug.schema'
import { cn } from 'cn'
import { DebugRowsTable } from '../DebugRowsTable/DebugRowsTable'
import { actionLabels, useDebugActions } from './useDebugActions/useDebugActions'
import {
  DebugActionDialog,
  DebugLogs,
  DebugRowCard,
  type LogFilters,
} from './DebugSectionParts/DebugSectionParts'

const descriptions: Record<DebugSection, string> = {
  overview: 'Machine resources and the health of Agent Center’s services.',
  'project-servers':
    'Development servers, occupied ports, response times and recovery controls.',
  'agent-processes': 'Working agents, recent failures and runtime recovery.',
  'terminal-processes': 'Terminal sessions and the resources they are using.',
  'background-jobs': 'Schedules, recent runs and job failures.',
  network: 'Tailscale connectivity and paired devices.',
  database: 'Local SQLite health, migration versions and backups.',
  logs: 'Recent errors and output from development servers and app updates.',
  worktrees: 'Checkout status, disk usage and cleanup eligibility.',
  'app-updates': 'Running build, installed revisions and the latest update.',
}

export function DebugSectionView(props: {
  section: DebugSection
  label: string
  projectId: string
}) {
  const path =
    props.projectId === 'current'
      ? `/api/debug/${props.section}`
      : `/api/debug/project/${props.projectId}/${props.section}`
  const refreshInterval =
    props.section === 'database' || props.section === 'worktrees' ? 60_000 : 5000
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    path,
    (path: string) => apiGet({ path, schema: debugViewSchema }),
    { refreshInterval, shouldRetryOnError: false },
  )
  const [logFilters, setLogFilters] = useState<LogFilters>({
    query: '',
    source: 'all',
    severity: 'all',
  })
  const {
    pending,
    setPending,
    busy,
    feedback,
    actionError,
    investigating,
    copying,
    request,
    run,
    copy,
    investigate,
  } = useDebugActions({ projectId: props.projectId, refresh: mutate })

  return (
    <div className='@container flex min-w-0 flex-col gap-4'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='flex min-w-0 flex-col gap-1'>
          <h2 className='text-lg font-medium'>{props.label}</h2>
          <p className='max-w-xl text-sm text-muted-foreground text-pretty'>
            {descriptions[props.section]}
          </p>
          {data && (
            <p className='text-xs text-muted-foreground'>
              {data.project} · Updated {new Date(data.sampledAt).toLocaleTimeString()}
            </p>
          )}
        </div>
        <Button
          size='sm'
          variant='outline'
          disabled={isValidating}
          onClick={() => void mutate()}
        >
          <RefreshCwIcon
            data-icon='inline-start'
            className={isValidating ? 'motion-safe:animate-spin' : undefined}
          />
          Refresh
        </Button>
      </div>
      {props.section === 'overview' && (
        <div className='flex flex-wrap gap-2'>
          <Button
            size='sm'
            variant='outline'
            disabled={copying}
            onClick={() => void copy()}
          >
            <CopyIcon data-icon='inline-start' />
            {copying ? 'Collecting diagnostics…' : 'Copy diagnostics'}
          </Button>
          <Button size='sm' disabled={investigating} onClick={() => void investigate()}>
            <MessageCircleMoreIcon data-icon='inline-start' />
            {investigating ? 'Preparing diagnostics…' : 'Investigate with AI'}
          </Button>
        </div>
      )}
      {feedback && (
        <p role='status' className='text-sm text-success'>
          {feedback}
        </p>
      )}
      {actionError && (
        <Alert variant='destructive'>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}
      {error ? (
        <ErrorState
          message={error instanceof Error ? error.message : String(error)}
          onRetry={() => void mutate()}
        />
      ) : isLoading || !data ? (
        <div
          role='status'
          aria-label={`Loading ${props.label}`}
          className='grid gap-3 @[700px]:grid-cols-2'
        >
          {[0, 1, 2].map((item) => (
            <Skeleton key={item} className='h-32 w-full rounded-lg' />
          ))}
        </div>
      ) : props.section === 'logs' ? (
        <DebugLogs
          logs={data.logs ?? []}
          filters={logFilters}
          setFilters={setLogFilters}
        />
      ) : data.rows.length === 0 ? (
        <EmptyState
          icon={<ActivityIcon />}
          title={`No ${props.label.toLowerCase()} to display`}
          body='New activity will appear here as it becomes available.'
        />
      ) : (
        <>
          {props.section === 'terminal-processes' && (
            <DebugRowsTable
              rows={data.rows}
              actionLabels={actionLabels}
              onAction={request}
            />
          )}
          <div
            className={cn(
              'grid min-w-0 gap-3 @[700px]:grid-cols-2',
              props.section === 'terminal-processes' && '@[850px]:hidden',
            )}
          >
            {data.rows.map((row) => (
              <DebugRowCard key={row.id} row={row} onAction={request} />
            ))}
          </div>
        </>
      )}
      <DebugActionDialog
        pending={pending}
        busy={busy}
        actionError={actionError}
        onClose={() => setPending(null)}
        onRun={() => void run()}
      />
    </div>
  )
}
