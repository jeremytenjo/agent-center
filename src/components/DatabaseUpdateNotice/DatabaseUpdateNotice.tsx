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
      /** Starts a Database Update Agent conversation that does the update. */
      agent?: { label: string }
    }

/**
 * What to say when the shared database was migrated by newer code. The
 * Agent Center offers to update itself; Agent Center Preview can only be moved to a
 * newer checkout. Either can hand the work to the Database Update Agent, except
 * while an update is already under way.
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
      agent: { label: 'Fix with agent' },
    }
  const title = 'Your database was updated by Agent Center Preview'
  if (!view?.available)
    return {
      visible: true,
      title,
      body: 'This version cannot open it until Agent Center is updated.',
      agent: { label: 'Update with agent' },
    }
  if (view.preparing || view.update?.phase === 'preparing')
    return {
      visible: true,
      title,
      body: 'Preparing the update in the background. Agent Center restarts into it when it is ready, and your project windows reopen.',
      action: { label: 'Preparing update…', disabled: true },
    }
  if (view.restartPending)
    return view.update?.phase === 'waiting'
      ? {
          visible: true,
          title,
          body: `The update is ready. ${view.update.reason} Agent Center restarts into it when it finishes.`,
          action: { label: 'Restarting…', disabled: true },
        }
      : {
          visible: true,
          title,
          body: 'The update is ready. Update now restarts Agent Center into it; your project windows reopen.',
          action: { label: 'Update now', disabled: false },
        }
  if (!view.updateAvailable)
    return {
      visible: true,
      title,
      body: 'Its migrations are not on local main yet. Merge them into main, then update Agent Center, or let the agent find them and do it with you.',
      action: { label: 'Update now', disabled: true },
      agent: { label: 'Update with agent' },
    }
  return {
    visible: true,
    title,
    body:
      (view.update?.phase === 'failed'
        ? `The last update failed: ${view.update.message} `
        : '') +
      'This version cannot open it. Update now prepares the latest main in the background and restarts when it is ready; your project windows reopen.',
    action: { label: 'Update now', disabled: false },
    agent: { label: 'Update with agent' },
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
  const [startingAgent, setStartingAgent] = useState(false)
  const notice = databaseUpdateNotice({ newer: database.data === true, view: host.data })
  if (!notice.visible) return null
  return (
    <div className='shrink-0 border-b border-border px-3 py-2'>
      <Alert
        variant='warning'
        role='alert'
        // The actions sit in the corner; keep the text clear of them.
        className={
          notice.action && notice.agent
            ? 'has-data-[slot=alert-action]:pr-60'
            : 'has-data-[slot=alert-action]:pr-36'
        }
      >
        <DatabaseIcon />
        <AlertTitle>{notice.title}</AlertTitle>
        <AlertDescription className='text-pretty'>
          {notice.body}
          {error ? <span className='block text-destructive'>{error}</span> : null}
        </AlertDescription>
        {notice.action || notice.agent ? (
          <AlertAction className='flex gap-2'>
            {notice.agent ? (
              <Button
                size='xs'
                variant={notice.action && !notice.action.disabled ? 'outline' : 'default'}
                disabled={startingAgent}
                onClick={async () => {
                  setError('')
                  setStartingAgent(true)
                  try {
                    await window.agentCenterDesktop?.startDatabaseAgent?.()
                  } catch (caught) {
                    setError(caught instanceof Error ? caught.message : String(caught))
                  } finally {
                    setStartingAgent(false)
                  }
                }}
              >
                {startingAgent ? 'Starting agent…' : notice.agent.label}
              </Button>
            ) : null}
            {notice.action ? (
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
            ) : null}
          </AlertAction>
        ) : null}
      </Alert>
    </div>
  )
}
