import { removeNextConfigOverlay } from '../../inspector/nextConfigOverlay/nextConfigOverlay'
import {
  allocatePreviewPort,
  releasePreviewPort,
  reservePreviewPort,
} from './utils/previewPorts/previewPorts'
import { resolvePreviewLaunch } from './utils/previewLaunch/previewLaunch'
import {
  previewRunning,
  signalPreview,
  spawnPreview,
  terminatePreview,
  type Preview,
} from './utils/previewProcess/previewProcess'

/** Each key identifies one agent, not a browser tab. */
export function createAgentPreviews() {
  const previews = new Map<string, Preview>()
  const starting = new Map<string, Promise<Preview>>()
  const stopping = new Map<string, Promise<void>>()

  async function start(props: {
    key: string
    root: string
    projectRoot?: string
    label?: string
  }): Promise<Preview> {
    await stopping.get(props.key)
    const current = previews.get(props.key)
    if (
      current &&
      !current.stopped &&
      current.child.exitCode === null &&
      current.child.signalCode === null &&
      !current.error
    )
      return current
    const pending = starting.get(props.key)
    if (pending) return pending
    const operation = (async () => {
      if (current?.reservation) {
        const reservation = current.reservation
        current.reservation = undefined
        await releasePreviewPort(reservation)
      }
      const port = current?.port ?? (await allocatePreviewPort())
      const launch = await resolvePreviewLaunch({
        root: props.root,
        projectRoot: props.projectRoot,
        port,
      })
      const preview = await spawnPreview({
        launch,
        port,
        root: props.root,
        projectRoot: props.projectRoot,
        label: props.label ?? current?.label ?? props.key,
      })
      previews.set(props.key, preview)
      return preview
    })()
    starting.set(props.key, operation)
    try {
      return await operation
    } finally {
      starting.delete(props.key)
    }
  }

  async function pause(props: { key: string }): Promise<void> {
    const preview = previews.get(props.key)
    if (!preview || preview.stopped) return stopping.get(props.key)
    const operation = (async () => {
      preview.stopped = true
      preview.ready = false
      if (!(await terminatePreview(preview))) return
      if (preview.nextOverlay) removeNextConfigOverlay(preview.nextOverlay)
      const reservation = await reservePreviewPort(preview.port)
      if (previews.get(props.key) !== preview) {
        reservation.close()
        return
      }
      reservation.unref()
      preview.reservation = reservation
    })()
    stopping.set(props.key, operation)
    try {
      await operation
    } finally {
      stopping.delete(props.key)
    }
  }

  async function resume(props: { key: string }): Promise<void> {
    const preview = previews.get(props.key)
    if (!preview) throw new Error('Preview server no longer exists.')
    await start({
      key: props.key,
      root: preview.root,
      projectRoot: preview.projectRoot,
      label: preview.label,
    })
  }

  function stop(props: { key: string }): void {
    const preview = previews.get(props.key)
    if (!preview) return
    previews.delete(props.key)
    preview.reservation?.close()
    if (preview.nextOverlay) removeNextConfigOverlay(preview.nextOverlay)
    if (previewRunning(preview)) signalPreview(preview)
  }

  async function status(props: { key: string }): Promise<{
    port?: number
    state: 'starting' | 'running' | 'stopped' | 'failed' | 'missing'
    error?: string
  }> {
    const preview = previews.get(props.key)
    if (!preview) return { state: 'missing' }
    if (preview.stopped) return { port: preview.port, state: 'stopped' }
    if (preview.error)
      return { port: preview.port, state: 'failed', error: preview.error }
    if (preview.ready) return { port: preview.port, state: 'running' }
    try {
      await fetch(`http://127.0.0.1:${preview.port}/`, {
        signal: AbortSignal.timeout(1000),
      })
      preview.ready = true
      return { port: preview.port, state: 'running' }
    } catch {
      return { port: preview.port, state: 'starting' }
    }
  }

  async function list(): Promise<{
    previews: { key: string; label: string; port?: number; state: string }[]
  }> {
    return {
      previews: await Promise.all(
        Array.from(previews.entries()).map(async ([key, preview]) => ({
          key,
          label: preview.label,
          ...(await status({ key })),
        })),
      ),
    }
  }

  function close(): void {
    Array.from(previews.keys()).forEach((key) => stop({ key }))
  }
  return { start, status, pause, resume, list, stop, close }
}
