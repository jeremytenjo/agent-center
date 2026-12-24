import { useState } from 'react'
import { apiPost } from '../../../../../utils/api/api/api'
import { type DebugAction, type DebugRow } from '../../../../../schemas/debug.schema'
import {
  debugSnapshot,
  investigateDiagnostics,
} from '../utils/debugDiagnostics/debugDiagnostics'

export const actionLabels: Record<DebugAction, string> = {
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

const messageOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : String(failure)

/** Confirmed host actions on a row, and copying or investigating the diagnostics. */
export function useDebugActions(props: {
  projectId: string
  refresh: () => Promise<unknown>
}) {
  const [pending, setPending] = useState<{ action: DebugAction; row: DebugRow } | null>(
    null,
  )
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [actionError, setActionError] = useState('')
  const [investigating, setInvestigating] = useState(false)
  const [copying, setCopying] = useState(false)
  const request = (action: DebugAction, row: DebugRow): void => {
    setActionError('')
    setPending({ action, row })
  }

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
      await props.refresh()
    } catch (failure) {
      setActionError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  const snapshot = () => debugSnapshot({ projectId: props.projectId })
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
      setActionError(messageOf(failure))
    } finally {
      setCopying(false)
    }
  }
  const investigate = async (): Promise<void> => {
    if (investigating) return
    setInvestigating(true)
    setActionError('')
    try {
      await investigateDiagnostics({ projectId: props.projectId })
    } catch (failure) {
      setActionError(messageOf(failure))
    } finally {
      setInvestigating(false)
    }
  }

  return {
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
  }
}
