import { useEffect, useRef, useState } from 'react'
import { type PortConflict } from '../../../../modules/workspace/ui/PortConflictNotice/PortConflictNotice'
import { MAIN_WORKSPACE_ID } from '../../../../modules/workspace/lib/workspaceScope/workspaceScope'
import { type PreviewStatus } from '../../utils/previewScript'
import { probePreviewUrl } from '../../utils/probePreviewUrl/probePreviewUrl'
import { previewIdFor } from '../../workspaceDockContext'
import { desktopBridge } from '../../../../utils/host/host/host'

/** Whether the preview address answers, and which project serves it. */
export function usePreviewProbe(props: {
  project?: boolean
  url: string
  workspaceId: string
  attempt: number
  previewBooting: boolean
  devRunning: boolean
}) {
  const { workspaceId, attempt, previewBooting, devRunning } = props
  const [status, setStatus] = useState<PreviewStatus>(
    props.project ? 'checking' : 'running',
  )
  const checkedKey = useRef<string | null>(null)
  // Another project may already serve this address; check before showing it.
  const [conflict, setConflict] = useState<PortConflict | null>(null)
  const [openedAnyway, setOpenedAnyway] = useState<string | null>(null)
  const checksOwner = Boolean(props.project) && workspaceId === MAIN_WORKSPACE_ID
  useEffect(() => {
    if (!props.project || !props.url) return
    const controller = new AbortController()
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // Only a new address or an explicit retry hides the current result. The
    // dev-running and booting flags change while the server starts, and
    // resetting on them flashes "Checking" over the start screen.
    const key = `${props.url}#${attempt}`
    if (checkedKey.current !== key) {
      checkedKey.current = key
      setStatus('checking')
      setConflict(null)
    }
    const check = (): void => {
      void probePreviewUrl({
        url: props.url,
        checksOwner,
        signal: controller.signal,
      })
        .then((result) => {
          if (disposed) return
          if (result.running) {
            setConflict(result.conflict)
            setStatus('running')
            return
          }
          setConflict(null)
          setStatus('unavailable')
          // A booting dev server and a freshly started npm script both need a
          // moment before the port answers.
          if (previewBooting || devRunning) timer = setTimeout(check, 1500)
        })
        .catch(() => {
          if (disposed) return
          setConflict(null)
          setStatus('unavailable')
          if (previewBooting || devRunning) timer = setTimeout(check, 1500)
        })
    }
    check()
    return () => {
      disposed = true
      controller.abort()
      if (timer) clearTimeout(timer)
    }
  }, [props.project, props.url, checksOwner, previewBooting, devRunning, attempt])
  return { status, conflict, setConflict, openedAnyway, setOpenedAnyway }
}

/** Reloads the preview, or rechecks it, when the workspace asks for a refresh. */
export function usePreviewRefreshEvent(props: {
  panelId: string
  status: PreviewStatus
  workspaceId: string
  retry: () => void
}) {
  const { status, workspaceId } = props
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const refresh = (event: Event) => {
      if (
        (event as CustomEvent<string>).detail !==
        previewIdFor({ workspaceId, panelId: props.panelId })
      )
        return
      if (status !== 'running') {
        props.retry()
        return
      }
      desktopBridge()?.reloadPreview(
        previewIdFor({ workspaceId, panelId: props.panelId }),
      )
      if (!desktopBridge() && frame.current) {
        // Reassigning the same URL reloads a cross-origin frame.
        const src = frame.current.src
        frame.current.src = src
      }
    }
    window.addEventListener('workspace-refresh-preview', refresh)
    return () => window.removeEventListener('workspace-refresh-preview', refresh)
  }, [props.panelId, status, workspaceId])
  return { frame }
}
