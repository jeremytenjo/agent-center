import { useState } from 'react'
import useSWR from 'swr'
import {
  ActivityIcon,
  CopyIcon,
  MessageCircleMoreIcon,
  RefreshCwIcon,
  SearchIcon,
} from 'lucide-react'
import { z } from 'zod'
import {
  encodeAttachments,
  attachmentsFit,
} from '@agent-center/modules/conversations/core/chatAttachments/chatAttachments'
import { apiGet, apiPost } from '@agent-center/utils/api/api/api'
import {
  Badge,
  EmptyState,
  ErrorState,
  formatStatusLabel,
} from '../../../../components/ui/Ui'
import { Button } from '../../../../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../../../components/ui/card'
import { Input } from '../../../../components/ui/input'
import { Skeleton } from '../../../../components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select'
import { Alert, AlertDescription } from '../../../../components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../components/ui/alert-dialog'
import {
  debugViewSchema,
  type DebugAction,
  type DebugRow,
  type DebugSection,
} from '../../../../schemas/debug.schema'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../../../schemas/agentType.schema'
import { openAgentRail } from '@agent-center/modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { cn } from 'cn'
import { DebugRowsTable } from '../DebugRowsTable/DebugRowsTable'
import { globalPageHref } from '@agent-center/utils/host/host/gatewayScope'

const actionLabels: Record<DebugAction, string> = {
  'start-server': 'Start',
  'stop-server': 'Stop',
  'restart-server': 'Restart',
  'stop-agent': 'Stop agent',
  'stop-feature-agent': 'Stop agent',
  'restart-runtime': 'Restart runtime',
  'run-job': 'Run now',
  'sync-email': 'Sync email',
  'terminate-terminal': 'Terminate',
}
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
  const [query, setQuery] = useState('')
  const [source, setSource] = useState('all')
  const [severity, setSeverity] = useState('all')
  const [pending, setPending] = useState<{ action: DebugAction; row: DebugRow } | null>(
    null,
  )
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [actionError, setActionError] = useState('')
  const [investigating, setInvestigating] = useState(false)
  const [copying, setCopying] = useState(false)
  const sources = [...new Set(data?.logs?.map((log) => log.source) ?? [])].sort()
  const filtered =
    data?.logs?.filter(
      (log) =>
        (source === 'all' || log.source === source) &&
        (severity === 'all' || log.level === severity) &&
        `${log.source} ${log.message}`.toLowerCase().includes(query.toLowerCase()),
    ) ?? []

  const run = async (): Promise<void> => {
    if (!pending || busy) return
    setBusy(true)
    setActionError('')
    setFeedback('')
    try {
      await apiPost({
        path:
          props.projectId === 'current'
            ? '/api/debug/action'
            : `/api/debug/project/${props.projectId}/action`,
        body: { action: pending.action, id: pending.row.id },
      })
      setPending(null)
      setFeedback(`${actionLabels[pending.action]} requested successfully.`)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const snapshot = async (): Promise<string> => {
    const diagnostics = await Promise.all(
      [
        'overview',
        'project-servers',
        'agent-processes',
        'terminal-processes',
        'background-jobs',
        'network',
        'database',
        'logs',
        'worktrees',
        'app-updates',
      ].map(async (section) => {
        try {
          const view = await apiGet({
            path:
              props.projectId === 'current'
                ? `/api/debug/${section}`
                : `/api/debug/project/${props.projectId}/${section}`,
            schema: debugViewSchema,
          })
          return {
            ...view,
            logs: view.logs?.filter((log) => log.level !== 'info').slice(0, 35),
          }
        } catch (failure) {
          return {
            section,
            error: failure instanceof Error ? failure.message : String(failure),
          }
        }
      }),
    )
    return JSON.stringify({ collectedAt: new Date().toISOString(), diagnostics }, null, 2)
  }
  const copy = async (): Promise<void> => {
    if (copying) return
    setCopying(true)
    setActionError('')
    setFeedback('')
    try {
      // iOS requires the clipboard operation to begin within the tap's activation.
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': snapshot().then(
              (text) => new Blob([text], { type: 'text/plain' }),
            ),
          }),
        ])
      } else {
        await navigator.clipboard.writeText(await snapshot())
      }
      setFeedback('Diagnostics copied.')
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCopying(false)
    }
  }
  const investigate = async (): Promise<void> => {
    if (investigating) return
    setInvestigating(true)
    setActionError('')
    try {
      const diagnostics = await snapshot()
      const file = new File([diagnostics], 'agent-center-diagnostics.json', {
        type: 'application/json',
      })
      if (!attachmentsFit({ files: [file] }))
        throw new Error(
          'Diagnostics exceed the attachment limit. Select a project or copy the diagnostics instead.',
        )
      const created = await apiPost({
        path: '/api/agent-conversations?scope=global',
        body: {
          typeId: PERSONAL_ASSISTANT_TYPE_ID,
          title: 'Investigate system diagnostics',
        },
        schema: z.object({ conversation: z.object({ id: z.string() }) }),
      })
      const id = created.conversation.id
      await apiPost({
        path: `/api/agent-conversations/${id}/messages?scope=global`,
        body: {
          message:
            'Investigate the attached Agent Center diagnostics. Identify causes of errors and recommend recovery steps.',
          attachments: (await encodeAttachments({ files: [file] })).attachments,
        },
      })
      openAgentRail()
      const href = globalPageHref(
        `#/personal-assistant?conversation=${encodeURIComponent(id)}`,
      )
      if (href.startsWith('#')) window.location.hash = href
      else window.location.href = href
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setInvestigating(false)
    }
  }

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
        <>
          <div className='flex flex-col gap-2 @[600px]:flex-row'>
            <div className='relative min-w-0 flex-1'>
              <SearchIcon className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground' />
              <Input
                aria-label='Search logs'
                placeholder='Search logs…'
                className='pl-9'
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <Select value={source} onValueChange={setSource}>
              <SelectTrigger aria-label='Log source' className='w-full @[600px]:w-44'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='all'>All services</SelectItem>
                {sources.map((item) => (
                  <SelectItem key={item} value={item}>
                    {item}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={severity} onValueChange={setSeverity}>
              <SelectTrigger aria-label='Log severity' className='w-full @[600px]:w-36'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='all'>All levels</SelectItem>
                <SelectItem value='info'>Info</SelectItem>
                <SelectItem value='warning'>Warning</SelectItem>
                <SelectItem value='error'>Error</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {filtered.length === 0 ? (
            <EmptyState
              icon={<ActivityIcon />}
              title='No matching logs'
              body='Recent service output and errors appear here.'
            />
          ) : (
            <Card className='gap-0 py-0'>
              <CardContent className='divide-y divide-border p-0'>
                {filtered.map((log, index) => (
                  <div key={`${log.source}-${index}`} className='flex flex-col gap-2 p-3'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <Badge
                        tone={
                          log.level === 'error'
                            ? 'bad'
                            : log.level === 'warning'
                              ? 'warn'
                              : 'neutral'
                        }
                      >
                        {formatStatusLabel(log.level)}
                      </Badge>
                      <span className='text-xs font-medium'>{log.source}</span>
                      {log.at && (
                        <span className='text-xs text-muted-foreground'>
                          {new Date(log.at).toLocaleString()}
                        </span>
                      )}
                    </div>
                    <p className='break-all whitespace-pre-wrap font-mono text-xs text-muted-foreground'>
                      {log.message}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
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
              onAction={(action, row) => {
                setActionError('')
                setPending({ action, row })
              }}
            />
          )}
          <div
            className={cn(
              'grid min-w-0 gap-3 @[700px]:grid-cols-2',
              props.section === 'terminal-processes' && '@[850px]:hidden',
            )}
          >
            {data.rows.map((row) => (
              <Card key={row.id} className='min-w-0 gap-3 py-4'>
                <CardHeader className='flex flex-wrap items-start justify-between gap-2 px-4'>
                  <CardTitle className='min-w-0 break-words text-sm'>
                    {row.title}
                  </CardTitle>
                  {row.status && (
                    <Badge tone={row.tone === 'warning' ? 'warn' : row.tone}>
                      {formatStatusLabel(row.status)}
                    </Badge>
                  )}
                </CardHeader>
                <CardContent className='flex flex-col gap-3 px-4'>
                  <dl className='grid gap-2'>
                    {row.fields.map((item) => (
                      <div
                        key={item.label}
                        className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm'
                      >
                        <dt className='text-muted-foreground'>{item.label}</dt>
                        <dd className='min-w-0 break-all text-right font-medium tabular-nums'>
                          {item.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {row.detail && (
                    <p className='break-words text-xs text-muted-foreground'>
                      {row.detail}
                    </p>
                  )}
                  {row.actions?.length ? (
                    <div className='flex flex-wrap gap-2 border-t border-border pt-3'>
                      {row.actions.map((action) => (
                        <Button
                          key={action}
                          variant='outline'
                          size='sm'
                          onClick={() => {
                            setActionError('')
                            setPending({ action, row })
                          }}
                        >
                          {actionLabels[action]}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
      <AlertDialog
        open={Boolean(pending)}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending ? `${actionLabels[pending.action]} ${pending.row.title}?` : ''}
            </AlertDialogTitle>
            <AlertDialogDescription>
              This action affects the running service or workspace on the host machine.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {actionError && (
            <Alert variant='destructive'>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault()
                void run()
              }}
            >
              {busy ? 'Working…' : pending && actionLabels[pending.action]}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
