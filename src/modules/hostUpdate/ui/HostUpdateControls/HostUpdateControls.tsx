import { useState } from 'react'
import { ArrowUpCircleIcon, GitCommitIcon, RotateCcwIcon } from 'lucide-react'

import { cn } from 'cn'
import { Button } from '@agent-center/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@agent-center/components/ui/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@agent-center/components/ui/dropdown-menu'
import type { HostView } from '@agent-center/utils/host/desktopBridgeTypes/desktopBridgeTypes'
import { useHostView } from '@agent-center/modules/hostUpdate/lib'
import { desktopBridge } from '@agent-center/utils/host/host/host'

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
      /** Why the last background update failed. */
      error?: string
    }

const short = (commit: string | null | undefined): string => (commit ?? '').slice(0, 7)
const count = (behind: number, noun: string): string =>
  behind === 1 ? `1 ${noun}` : `${behind || 'New'} ${noun}s`

export function hostUpdateSummary(view: HostView | undefined): HostUpdateSummary {
  if (!view?.available || !view.isHostProject || view.promotion) return { visible: false }
  const dev = view.build === 'dev'
  const error = view.update?.phase === 'failed' ? view.update.message : undefined
  const canRollBack = !dev && Boolean(view.previous)
  if (!dev && (!view.current || view.preparing || view.update?.phase === 'preparing'))
    return { visible: false }
  if (view.preparing || view.update?.phase === 'preparing')
    return {
      visible: true,
      label: 'Preparing update…',
      title:
        'Building Agent Center in the background. Click Update in Agent Center when ready.',
      highlight: true,
      canUpdate: false,
      updateLabel: 'Preparing update…',
      canRollBack: false,
    }
  // A snapshot promoted elsewhere waits for the person: Update restarts into it.
  if (!dev && view.restartPending && view.current)
    return view.update?.phase === 'waiting'
      ? {
          visible: true,
          label: 'Update ready',
          title: `${view.update.reason} Agent Center restarts into ${short(view.current.commit)} when it finishes, and your project windows reopen.`,
          highlight: true,
          canUpdate: false,
          updateLabel: 'Restarts when agents finish',
          canRollBack: false,
          error,
        }
      : {
          visible: true,
          label: 'Update ready',
          title: `Agent Center ${short(view.current.commit)} is ready. Updating restarts Agent Center into it once no agent is running, and your project windows reopen.`,
          highlight: true,
          canUpdate: true,
          updateLabel: `Restart into ${short(view.current.commit)}`,
          canRollBack: false,
          error,
        }
  if (!view.current)
    return {
      visible: true,
      label: dev ? 'No Agent Center build' : 'Running from source',
      title:
        'Agent Center Preview runs from this checkout. Create Agent Center from local main to use it for everything else.',
      highlight: true,
      canUpdate: Boolean(view.latestCommit),
      updateLabel: `Create Agent Center from Main (${short(view.latestCommit)})`,
      canRollBack: false,
      error,
    }
  if (dev && view.updateAvailable)
    return {
      visible: true,
      label: count(view.behind, 'update') + ' to promote',
      title: `Agent Center runs ${short(view.current.commit)}; local main is at ${short(view.latestCommit)}.`,
      highlight: true,
      canUpdate: true,
      updateLabel: `Promote ${short(view.latestCommit)} to Agent Center`,
      canRollBack,
      error,
    }
  return {
    visible: true,
    label: (dev ? 'Agent Center ' : '') + short(view.current.commit),
    title: `Agent Center runs ${short(view.current.commit)}.`,
    highlight: false,
    canUpdate: false,
    updateLabel: 'Up to date',
    canRollBack,
    error,
  }
}

/** Title bar control for updating or rolling back the Agent Center host. */
export function HostUpdateControls() {
  const { data, mutate } = useHostView()
  const [confirm, setConfirm] = useState<Pending | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [error, setError] = useState('')
  const summary = hostUpdateSummary(data)
  if (!summary.visible) return null

  const run = async (action: Pending): Promise<void> => {
    setPending(action)
    setError('')
    try {
      // An update is prepared in the background; a rollback restarts the host.
      if (action === 'update') {
        await desktopBridge()?.updateHost?.()
        setPending(null)
        void mutate()
      } else await desktopBridge()?.rollbackHost?.()
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message.replace(
              /^Error invoking remote method '[^']+': (Error: )?/,
              '',
            )
          : String(caught),
      )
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
            className={cn(
              '[app-region:no-drag] max-md:size-6 max-md:px-0!',
              summary.highlight && 'text-info',
            )}
            title={summary.title}
            disabled={pending !== null}
          >
            {summary.highlight ? (
              <ArrowUpCircleIcon data-icon='inline-start' />
            ) : (
              <GitCommitIcon data-icon='inline-start' />
            )}
            <span className='max-md:sr-only'>
              {pending === 'rollback' ? 'Rolling Back…' : summary.label}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align='end'
          className='w-[min(18rem,calc(100vw-1rem))] [app-region:no-drag]'
        >
          <p className='px-2 py-1.5 text-xs text-pretty text-muted-foreground'>
            {summary.title}
          </p>
          <DropdownMenuSeparator />
          {summary.canUpdate || data?.build === 'dev' ? (
            <DropdownMenuItem
              disabled={!summary.canUpdate}
              onSelect={() => void run('update')}
            >
              <ArrowUpCircleIcon />
              {summary.updateLabel}
            </DropdownMenuItem>
          ) : null}
          {summary.canRollBack ? (
            <DropdownMenuItem onSelect={() => setConfirm('rollback')}>
              <RotateCcwIcon />
              Roll Back to {previous} and Restart
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {error || summary.error ? (
        <span
          role='alert'
          className='max-w-[min(15vw,20rem)] truncate max-sm:sr-only text-xs text-destructive [app-region:no-drag]'
          title={error || summary.error}
        >
          {error || summary.error}
        </span>
      ) : null}
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Roll back and restart Agent Center?</AlertDialogTitle>
            <AlertDialogDescription className='text-pretty'>
              {`Agent Center restarts on ${previous}. Agent Center refuses if an agent is still running.`}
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
              Roll Back and Restart
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
