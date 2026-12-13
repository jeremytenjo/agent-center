import { useState } from 'react'
import useSWR from 'swr'
import { DatabaseIcon } from 'lucide-react'

import { Alert, AlertAction, AlertDescription, AlertTitle } from '../ui/alert'
import { Button } from '../ui/button'
import { useHostView } from '../../hooks/useHostView/useHostView'
import type { HostView } from '../PreviewWorkspace/NativePreview'

type Notice =
  | { visible: false }
  | {
      visible: true
      title: string
      body: string
      action?: { label: string; disabled: boolean }
    }

/**
 * What to say when the shared database was migrated by newer code. The
 * everyday app offers to update itself; Agent Center Dev can only be moved to a
 * newer checkout.
 */
export function databaseUpdateNotice(props: {
  newer: boolean
  view: HostView | undefined
}): Notice {
  if (!props.newer) return { visible: false }
  const view = props.view
  if (view?.build === 'dev')
    return {
      visible: true,
      title: 'Your database is newer than this checkout',
      body: 'A newer build of Agent Center migrated it. Check out main, or a branch that includes those migrations.',
    }
  const title = 'Your database was updated by Agent Center Dev'
  if (!view?.available)
    return {
      visible: true,
      title,
      body: 'This version cannot open it until Agent Center is updated.',
    }
  if (view.preparing || view.update?.phase === 'preparing')
    return {
      visible: true,
      title,
      body: 'Preparing the update in the background. Agent Center restarts into it when it is ready, and your project windows reopen.',
      action: { label: 'Preparing update…', disabled: true },
    }
  if (view.restartPending)
    return {
      visible: true,
      title,
      body:
        view.update?.phase === 'waiting'
          ? `The update is ready. ${view.update.reason} Agent Center restarts into it when it finishes.`
          : 'The update is ready. Agent Center is restarting into it.',
      action: { label: 'Restarting…', disabled: true },
    }
  if (!view.updateAvailable)
    return {
      visible: true,
      title,
      body: 'Its migrations are not on local main yet. Merge them into main, then update Agent Center.',
      action: { label: 'Update now', disabled: true },
    }
  return {
    visible: true,
    title,
    body:
      (view.update?.phase === 'failed' ? `The last update failed: ${view.update.message} ` : '') +
      'This version cannot open it. Update now prepares the latest main in the background and restarts when it is ready; your project windows reopen.',
    action: { label: 'Update now', disabled: false },
  }
}

/** Reads whether the database was migrated by newer code than this app runs. */
async function readDatabaseNewer(): Promise<boolean> {
  const response = await fetch('/api/database/health', {
    signal: AbortSignal.timeout(5_000),
  })
  const body = (await response.json().catch(() => null)) as {
    error?: { details?: { reason?: string } }
    migrations?: { state: string }[]
  } | null
  if (!response.ok) return body?.error?.details?.reason === 'newer_than_code'
  return Boolean(body?.migrations?.some((item) => item.state === 'newer_than_code'))
}

/** A banner under the title bar when the database is ahead of this build. */
export function DatabaseUpdateNotice() {
  const database = useSWR('database:newer-than-code', readDatabaseNewer, {
    refreshInterval: 30_000,
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  })
  const host = useHostView()
  const [error, setError] = useState('')
  const notice = databaseUpdateNotice({ newer: database.data === true, view: host.data })
  if (!notice.visible) return null
  return (
    <div className='shrink-0 border-b border-border px-3 py-2'>
      <Alert variant='warning' role='alert'>
        <DatabaseIcon />
        <AlertTitle>{notice.title}</AlertTitle>
        <AlertDescription className='text-pretty'>
          {notice.body}
          {error ? <span className='block text-destructive'>{error}</span> : null}
        </AlertDescription>
        {notice.action ? (
          <AlertAction>
            <Button
              size='xs'
              disabled={notice.action.disabled}
              onClick={async () => {
                setError('')
                try {
                  await window.agentCenterDesktop?.updateHost?.()
                } catch (caught) {
                  setError(caught instanceof Error ? caught.message : String(caught))
                }
                void host.mutate()
              }}
            >
              {notice.action.label}
            </Button>
          </AlertAction>
        ) : null}
      </Alert>
    </div>
  )
}
