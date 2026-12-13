import { useState } from 'react'
import { ArrowUpCircleIcon, CheckIcon } from 'lucide-react'

import { cn } from '../../lib/utils'

import { Button } from '../ui/button'
import type { HostView } from '../PreviewWorkspace/NativePreview'
import { useHostView } from '../../hooks/useHostView/useHostView'

export type TitleBarUpdate =
  | { visible: false }
  | {
      visible: true
      label: string
      title: string
      canUpdate: boolean
      /** Shown while the click is being handed to the updater. */
      busyLabel: string
      /** Agent Center is up to date: the button is muted, with a check. */
      upToDate?: boolean
    }

const short = (commit: string | null | undefined): string => (commit ?? '').slice(0, 7)

/**
 * The title bar button beside New feature, on the projects screen too. Agent
 * Center shows Update while its snapshot is older than local main, the code
 * Agent Center Preview runs, or while a promoted snapshot waits for a restart. Agent Center Preview always shows it: Promote
 * builds Agent Center from local main, and it reads Promoted, disabled, when
 * Agent Center is already up to date. The Agent Center project shows neither,
 * since its update controls already offer both.
 */
export function titleBarUpdate(view: HostView | undefined): TitleBarUpdate {
  if (!view?.available || view.isHostProject) return { visible: false }
  const dev = view.build === 'dev'
  if (!dev && view.build !== 'everyday') return { visible: false }
  if (!view.current)
    // Without a snapshot there is no Agent Center to update; Promote creates it.
    return dev
      ? {
          visible: true,
          label: 'Promote',
          title: `There is no Agent Center build yet. Promoting builds it from local main (${short(view.latestCommit)}) in the background.`,
          canUpdate: Boolean(view.latestCommit),
          busyLabel: 'Promoting…',
        }
      : { visible: false }
  const busyLabel = dev ? 'Promoting…' : 'Updating…'
  if (view.preparing || view.update?.phase === 'preparing')
    return {
      visible: true,
      label: busyLabel,
      title: dev
        ? 'Building Agent Center from local main in the background. It restarts into the update once no agent runs there.'
        : 'Preparing the update in the background. Agent Center restarts into it once no agent is running, and your project windows reopen.',
      canUpdate: false,
      busyLabel,
    }
  // A snapshot promoted from Agent Center Preview waits until Update is clicked.
  if (!dev && view.restartPending)
    return view.update?.phase === 'waiting'
      ? {
          visible: true,
          label: 'Restarts when agents finish',
          title: `${view.update.reason} Agent Center restarts into the update when it finishes, and your project windows reopen.`,
          canUpdate: false,
          busyLabel,
        }
      : {
          visible: true,
          label: 'Update',
          title: `Agent Center ${short(view.current.commit)} is ready. Updating restarts Agent Center into it once no agent is running, and your project windows reopen.`,
          canUpdate: true,
          busyLabel,
        }
  if (!view.updateAvailable)
    return dev
      ? {
          visible: true,
          label: 'Promoted',
          upToDate: true,
          title: `Agent Center runs ${short(view.current.commit)}, the latest local main. Commit to main to promote more.`,
          canUpdate: false,
          busyLabel,
        }
      : { visible: false }
  return dev
    ? {
        visible: true,
        label: 'Promote',
        title: `Agent Center runs ${short(view.current.commit)}; local main is at ${short(view.latestCommit)}. Promoting builds Agent Center from local main in the background, and it restarts into it once no agent runs there.`,
        canUpdate: true,
        busyLabel,
      }
    : {
        visible: true,
        label: 'Update',
        title: `Agent Center runs ${short(view.current.commit)}; local main, which Agent Center Preview runs, is at ${short(view.latestCommit)}. Updating prepares it in the background and restarts once no agent is running.`,
        canUpdate: true,
        busyLabel,
      }
}

/** Updates or promotes Agent Center to local main. Renders nothing without an update. */
export function HostUpdateButton() {
  const { data, mutate } = useHostView()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const update = titleBarUpdate(data)
  if (!update.visible) return null

  const run = async (): Promise<void> => {
    setStarting(true)
    setError('')
    try {
      await window.agentCenterDesktop?.updateHost?.()
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message.replace(
              /^Error invoking remote method '[^']+': (Error: )?/,
              '',
            )
          : String(caught),
      )
    } finally {
      setStarting(false)
      void mutate()
    }
  }

  return (
    <>
      {error ? (
        <span
          role='alert'
          className='max-w-80 truncate text-xs text-destructive [app-region:no-drag]'
          title={error}
        >
          {error}
        </span>
      ) : null}
      <Button
        type='button'
        variant='titlebar'
        size='xs'
        className={cn('[app-region:no-drag]', !update.upToDate && 'text-info')}
        title={update.title}
        disabled={!update.canUpdate || starting}
        onClick={() => void run()}
      >
        {update.upToDate ? (
          <CheckIcon data-icon='inline-start' />
        ) : (
          <ArrowUpCircleIcon data-icon='inline-start' />
        )}
        {starting ? update.busyLabel : update.label}
      </Button>
    </>
  )
}
