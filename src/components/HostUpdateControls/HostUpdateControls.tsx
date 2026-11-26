import { useState } from 'react'
import useSWR from 'swr'
import { ArrowUpCircleIcon, GitCommitIcon, RotateCcwIcon } from 'lucide-react'

import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import type { HostView } from '../PreviewWorkspace/NativePreview'

type Pending = 'update' | 'rollback'
export type HostUpdateSummary =
  | { visible: false }
  | {
      visible: true
      label: string
      title: string
      highlight: boolean
      canUpdate: boolean
      updateLabel: string
      canRollBack: boolean
    }

const short = (commit: string | null | undefined): string => (commit ?? '').slice(0, 7)

/**
 * What the title bar shows for the pinned Agent Center snapshot. Only the
 * Agent Center project shows it, since that is where its changes are made.
 */
export function hostUpdateSummary(view: HostView | undefined): HostUpdateSummary {
  if (!view?.available || !view.isHostProject) return { visible: false }
  if (!view.current)
    return {
      visible: true,
      label: 'Running from source',
      title:
        'Agent Center runs from this checkout, so agent changes reload it. Pin it to a snapshot of main to keep it stable.',
      highlight: true,
      canUpdate: Boolean(view.latestCommit),
      updateLabel: `Pin to Main (${short(view.latestCommit)}) and Restart`,
      canRollBack: false,
    }
  if (view.updateAvailable)
    return {
      visible: true,
      label: view.behind === 1 ? '1 update' : `${view.behind || 'New'} updates`,
      title: `Agent Center runs ${short(view.current.commit)}; local main is at ${short(view.latestCommit)}.`,
      highlight: true,
      canUpdate: true,
      updateLabel: `Update to ${short(view.latestCommit)} and Restart`,
      canRollBack: Boolean(view.previous),
    }
  return {
    visible: true,
    label: short(view.current.commit),
    title: `Agent Center runs ${short(view.current.commit)}, the latest local main.`,
    highlight: false,
    canUpdate: false,
    updateLabel: 'Up to date',
    canRollBack: Boolean(view.previous),
  }
}

/** Title bar control for updating or rolling back the Agent Center host. */
export function HostUpdateControls() {
  const { data, mutate } = useSWR<HostView | undefined>(
    window.agentCenterDesktop?.hostStatus ? 'desktop:host-status' : null,
    () => window.agentCenterDesktop?.hostStatus?.(),
    { refreshInterval: 60_000, revalidateOnFocus: true },
  )
  const [confirm, setConfirm] = useState<Pending | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [error, setError] = useState('')
  const summary = hostUpdateSummary(data)
  if (!summary.visible) return null

  const run = async (action: Pending): Promise<void> => {
    setPending(action)
    setError('')
    try {
      // The host restarts on success, so this window goes away with it.
      if (action === 'update') await window.agentCenterDesktop?.updateHost?.()
      else await window.agentCenterDesktop?.rollbackHost?.()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(caught))
      setPending(null)
      void mutate()
    }
  }
  const previous = data?.available ? short(data.previous?.commit) : ''

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type='button'
            variant='titlebar'
            size='xs'
            className={cn('[app-region:no-drag]', summary.highlight && 'text-info')}
            title={summary.title}
            disabled={pending !== null}
          >
            {summary.highlight ? (
              <ArrowUpCircleIcon data-icon='inline-start' />
            ) : (
              <GitCommitIcon data-icon='inline-start' />
            )}
            {pending === 'update' ? 'Updating…' : pending === 'rollback' ? 'Rolling Back…' : summary.label}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-72 [app-region:no-drag]'>
          <p className='px-2 py-1.5 text-xs text-pretty text-muted-foreground'>{summary.title}</p>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!summary.canUpdate} onSelect={() => setConfirm('update')}>
            <ArrowUpCircleIcon />
            {summary.updateLabel}
          </DropdownMenuItem>
          {summary.canRollBack ? (
            <DropdownMenuItem onSelect={() => setConfirm('rollback')}>
              <RotateCcwIcon />
              Roll Back to {previous} and Restart
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {error ? (
        <span role='alert' className='max-w-80 truncate text-xs text-destructive [app-region:no-drag]' title={error}>
          {error}
        </span>
      ) : null}
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === 'rollback' ? 'Roll back and restart Agent Center?' : 'Update and restart Agent Center?'}
            </AlertDialogTitle>
            <AlertDialogDescription className='text-pretty'>
              {confirm === 'rollback'
                ? `Agent Center restarts on ${previous}. Agent Center refuses if an agent is still running.`
                : 'Agent Center pins itself to local main and restarts. Open chats and terminals reconnect after the restart. Agent Center refuses if an agent is still running.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = confirm
                setConfirm(null)
                if (action) void run(action)
              }}
            >
              {confirm === 'rollback' ? 'Roll Back and Restart' : 'Update and Restart'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
