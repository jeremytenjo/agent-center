import { useState } from 'react'
import useSWR from 'swr'
import { PowerIcon, RefreshCwIcon, SquareTerminalIcon } from 'lucide-react'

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
import { Button } from '../../../../components/ui/button'
import { Card, CardContent } from '../../../../components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../../../components/ui/empty'
import { Skeleton } from '../../../../components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui/table'
import { Badge, ErrorState, type Tone } from '../../../../components/ui/Ui'
import { useNow } from '../../../../hooks/useNow/useNow'
import type {
  TerminalProcess,
  TerminalProcessKind,
  TerminalProcessStatus,
  TerminalProcessesView,
} from '../../../../schemas/terminalProcess.schema'
import { apiGet, apiPost } from '../../../../utils/api'
import { formatTerminalProcessAge } from './utils/formatTerminalProcess'

const processesKey = '/api/terminal/processes'

const statusLabel: Record<TerminalProcessStatus, string> = {
  running: 'Running',
  detached: 'Detached',
  terminated: 'Terminated',
}

const statusTone: Record<TerminalProcessStatus, Tone> = {
  running: 'good',
  detached: 'neutral',
  terminated: 'bad',
}

const kindLabel: Record<TerminalProcessKind, string> = {
  terminal: 'Shell',
  script: 'NPM script',
  preview: 'Preview',
}

/**
 * Every terminal session the project server holds, including detached screen
 * sessions that outlived the window. Terminating one records it so its
 * terminal tab shows the termination instead of silently starting a new shell.
 */
export function TerminalProcessesSettings() {
  const { now } = useNow()
  const { data, error, isLoading, isValidating, mutate } = useSWR<TerminalProcessesView>(
    processesKey,
    (path: string) => apiGet<TerminalProcessesView>({ path }),
    { refreshInterval: 2500, revalidateOnFocus: true, shouldRetryOnError: false },
  )
  const [pending, setPending] = useState<TerminalProcess | null>(null)
  const [terminating, setTerminating] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [projectError, setProjectError] = useState<string | null>(null)
  const processes = data?.processes ?? []
  const running = processes.filter((process) => process.status === 'running').length

  const terminate = async (): Promise<void> => {
    if (!pending || terminating) return
    setTerminating(true)
    setActionError(null)
    try {
      await apiPost<{ process: TerminalProcess }>({
        path: `${processesKey}/terminate`,
        body: { sessionId: pending.id },
      })
      setPending(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setTerminating(false)
    }
  }

  // The desktop app focuses the project's window when one is open, or opens it.
  // This window stays on Agent Center settings either way.
  const openProject = (root: string): void => {
    setProjectError(null)
    void window.agentCenterDesktop
      ?.openProject(root, { keepCaller: true })
      .catch((failure: unknown) => {
        setProjectError(failure instanceof Error ? failure.message : String(failure))
      })
  }

  const closeDialog = (): void => {
    setPending(null)
    setActionError(null)
  }

  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='flex min-w-0 flex-col gap-1'>
          <h2 className='text-lg font-medium'>Terminal processes</h2>
          <p className='max-w-2xl text-sm text-muted-foreground text-pretty'>
            Terminal sessions this project is running, across the main checkout and its
            worktrees. Terminating one ends the process and leaves its terminal tab
            showing the termination.
          </p>
          {data?.available ? (
            <p className='text-xs text-muted-foreground text-pretty'>
              {processes.length === 0
                ? 'Refreshes automatically.'
                : `${processes.length} ${processes.length === 1 ? 'process' : 'processes'} · ${running} running · refreshes automatically`}
            </p>
          ) : null}
        </div>
        <Button
          variant='outline'
          size='sm'
          disabled={isValidating}
          onClick={() => void mutate()}
        >
          <RefreshCwIcon
            data-icon='inline-start'
            className={isValidating ? 'animate-spin' : undefined}
          />
          Refresh
        </Button>
      </div>
      {projectError ? (
        <Alert variant='destructive'>
          <AlertDescription>{projectError}</AlertDescription>
        </Alert>
      ) : null}
      {error ? (
        <ErrorState
          message={error instanceof Error ? error.message : String(error)}
          onRetry={() => void mutate()}
        />
      ) : isLoading || !data ? (
        <Card className='gap-0 py-0'>
          <CardContent className='flex flex-col gap-3 p-4'>
            <Skeleton className='h-4 w-40' />
            <Skeleton className='h-10 w-full' />
            <Skeleton className='h-10 w-full' />
            <Skeleton className='h-10 w-full' />
          </CardContent>
        </Card>
      ) : !data.available ? (
        <Empty className='min-h-64 border border-border bg-card/40'>
          <EmptyHeader>
            <EmptyMedia variant='icon'>
              <SquareTerminalIcon />
            </EmptyMedia>
            <EmptyTitle>Terminal control is unavailable</EmptyTitle>
            <EmptyDescription className='text-pretty'>
              This server does not expose terminal sessions, so there is nothing to list
              or terminate here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : processes.length === 0 ? (
        <Empty className='min-h-64 border border-border bg-card/40'>
          <EmptyHeader>
            <EmptyMedia variant='icon'>
              <SquareTerminalIcon />
            </EmptyMedia>
            <EmptyTitle>No terminal processes</EmptyTitle>
            <EmptyDescription className='text-pretty'>
              Open a terminal in the workspace and its process appears here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card className='gap-0 overflow-hidden py-0'>
          <CardContent className='p-0'>
            <Table>
              <TableHeader>
                <TableRow className='hover:bg-transparent'>
                  <TableHead className='pl-4'>Process</TableHead>
                  <TableHead>Project</TableHead>
                  <TableHead>Workspace</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className='text-right'>PID</TableHead>
                  <TableHead className='text-right'>Clients</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead className='pr-4 text-right'>
                    <span className='sr-only'>Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {processes.map((process) => (
                  <TableRow key={process.id}>
                    <TableCell className='max-w-72 pl-4'>
                      <div className='flex min-w-0 items-center gap-2'>
                        <SquareTerminalIcon
                          aria-hidden='true'
                          className='size-4 shrink-0 text-muted-foreground'
                        />
                        <div className='flex min-w-0 flex-col'>
                          <span className='truncate font-medium'>{process.title}</span>
                          <span className='truncate text-xs text-muted-foreground'>
                            {kindLabel[process.kind]}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell
                      className='max-w-48 truncate text-muted-foreground'
                      title={data.project.root}
                    >
                      {window.agentCenterDesktop ? (
                        <button
                          type='button'
                          className='max-w-full truncate rounded-sm underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
                          onClick={() => openProject(data.project.root)}
                        >
                          {data.project.name}
                        </button>
                      ) : (
                        data.project.name
                      )}
                    </TableCell>
                    <TableCell className='max-w-56 truncate text-muted-foreground'>
                      {process.workspaceName}
                    </TableCell>
                    <TableCell>
                      <Badge tone={statusTone[process.status]}>
                        {statusLabel[process.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className='text-right font-mono text-xs text-muted-foreground tabular-nums'>
                      {process.pid ?? '—'}
                    </TableCell>
                    <TableCell className='text-right text-xs text-muted-foreground tabular-nums'>
                      {process.status === 'terminated'
                        ? '—'
                        : process.clients > 0
                          ? process.clients
                          : '—'}
                    </TableCell>
                    <TableCell
                      className='text-xs text-muted-foreground'
                      title={
                        process.terminatedAt
                          ? new Date(process.terminatedAt).toLocaleString()
                          : process.startedAt
                            ? new Date(process.startedAt).toLocaleString()
                            : undefined
                      }
                    >
                      {process.terminatedAt
                        ? `Ended ${formatTerminalProcessAge({ at: process.terminatedAt, now })}`
                        : process.startedAt
                          ? formatTerminalProcessAge({ at: process.startedAt, now })
                          : '—'}
                    </TableCell>
                    <TableCell className='pr-4 text-right'>
                      {process.status === 'terminated' ? (
                        <span className='text-xs text-muted-foreground'>Ended</span>
                      ) : (
                        <Button
                          variant='destructive'
                          size='xs'
                          onClick={() => {
                            setActionError(null)
                            setPending(process)
                          }}
                        >
                          <PowerIcon data-icon='inline-start' />
                          Terminate
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      <AlertDialog
        open={Boolean(pending)}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending ? `Terminate ${pending.title}?` : 'Terminate this process?'}
            </AlertDialogTitle>
            <AlertDialogDescription className='text-pretty'>
              {pending
                ? `This ends the process in ${data?.project.name ?? 'this project'} / ${pending.workspaceName}. Its terminal tab keeps the session and shows it as terminated until you restart it.`
                : 'The process ends and its terminal tab shows the session as terminated.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {actionError ? (
            <Alert variant='destructive'>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant='destructive'
              disabled={terminating}
              onClick={(event) => {
                event.preventDefault()
                void terminate()
              }}
            >
              {terminating ? 'Terminating…' : 'Terminate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
