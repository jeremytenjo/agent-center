import { ActivityIcon, SearchIcon } from 'lucide-react'
import { Badge, EmptyState, formatStatusLabel } from '../../../../../components/ui/Ui'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import { Input } from '../../../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../components/ui/select'
import { Alert, AlertDescription } from '../../../../../components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../../components/ui/alert-dialog'
import { type DebugAction, type DebugRow } from '../../../../../schemas/debug.schema'
import type { Dispatch, SetStateAction } from 'react'
import type { DebugView } from '../../../../../schemas/debug.schema'
import { actionLabels } from '../useDebugActions/useDebugActions'

export type LogFilters = { query: string; source: string; severity: string }

export function DebugLogs(props: {
  logs: NonNullable<DebugView['logs']>
  filters: LogFilters
  setFilters: Dispatch<SetStateAction<LogFilters>>
}) {
  const { query, source, severity } = props.filters
  const setQuery = (query: string) =>
    props.setFilters((previous) => ({ ...previous, query }))
  const setSource = (source: string) =>
    props.setFilters((previous) => ({ ...previous, source }))
  const setSeverity = (severity: string) =>
    props.setFilters((previous) => ({ ...previous, severity }))
  const sources = [...new Set(props.logs.map((log) => log.source))].sort()
  const filtered = props.logs.filter(
    (log) =>
      (source === 'all' || log.source === source) &&
      (severity === 'all' || log.level === severity) &&
      `${log.source} ${log.message}`.toLowerCase().includes(query.toLowerCase()),
  )
  return (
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
  )
}

export function DebugRowCard(props: {
  row: DebugRow
  onAction: (action: DebugAction, row: DebugRow) => void
}) {
  const { row } = props
  return (
    <Card className='min-w-0 gap-3 py-4'>
      <CardHeader className='flex flex-wrap items-start justify-between gap-2 px-4'>
        <CardTitle className='min-w-0 break-words text-sm'>{row.title}</CardTitle>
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
          <p className='break-words text-xs text-muted-foreground'>{row.detail}</p>
        )}
        {row.actions?.length ? (
          <div className='flex flex-wrap gap-2 border-t border-border pt-3'>
            {row.actions.map((action) => (
              <Button
                key={action}
                variant='outline'
                size='sm'
                onClick={() => props.onAction(action, row)}
              >
                {actionLabels[action]}
              </Button>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function DebugActionDialog(props: {
  pending: { action: DebugAction; row: DebugRow } | null
  busy: boolean
  actionError: string
  onClose: () => void
  onRun: () => void
}) {
  const { pending, busy, actionError } = props
  return (
    <AlertDialog
      open={Boolean(pending)}
      onOpenChange={(open) => {
        if (!open && !busy) props.onClose()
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
              props.onRun()
            }}
          >
            {busy ? 'Working…' : pending && actionLabels[pending.action]}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
