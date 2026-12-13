import { useState } from 'react'
import { ArrowUpCircleIcon } from 'lucide-react'

import { Button } from '../ui/button'
import type { HostView } from '../PreviewWorkspace/NativePreview'
import { useHostView } from '../../hooks/useHostView/useHostView'

export type TitleBarUpdate =
  | { visible: false }
  | { visible: true; label: string; title: string; canUpdate: boolean }

const short = (commit: string | null | undefined): string => (commit ?? '').slice(0, 7)

/**
 * The title bar's Update button, shown beside New feature while
 * Agent Center runs a snapshot older than local main (the code Agent Center
 * Preview runs). Agent Center Preview never shows it, and neither does the
 * Agent Center project, whose update controls already offer the update.
 */
export function titleBarUpdate(view: HostView | undefined): TitleBarUpdate {
  if (!view?.available || view.build !== 'everyday' || view.isHostProject)
    return { visible: false }
  if (!view.current) return { visible: false }
  if (view.preparing || view.update?.phase === 'preparing')
    return {
      visible: true,
      label: 'Updating…',
      title:
        'Preparing the update in the background. Agent Center restarts into it once no agent is running, and your project windows reopen.',
      canUpdate: false,
    }
  if (view.restartPending)
    return {
      visible: true,
      label: 'Restarts when agents finish',
      title:
        view.update?.phase === 'waiting'
          ? `${view.update.reason} Agent Center restarts into the update when it finishes, and your project windows reopen.`
          : 'Agent Center is restarting into the update; your project windows reopen.',
      canUpdate: false,
    }
  if (!view.updateAvailable) return { visible: false }
  return {
    visible: true,
    label: 'Update',
    title: `Agent Center runs ${short(view.current.commit)}; local main, which Agent Center Preview runs, is at ${short(view.latestCommit)}. Updating prepares it in the background and restarts once no agent is running.`,
    canUpdate: true,
  }
}

/** Updates Agent Center to local main. Renders nothing when there is no update. */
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
        className='text-info [app-region:no-drag]'
        title={update.title}
        disabled={!update.canUpdate || starting}
        onClick={() => void run()}
      >
        <ArrowUpCircleIcon data-icon='inline-start' />
        {starting ? 'Updating…' : update.label}
      </Button>
    </>
  )
}
