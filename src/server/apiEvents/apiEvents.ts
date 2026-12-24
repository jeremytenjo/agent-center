import type { ServerResponse } from 'node:http'
import type { ApiBroadcastEvent } from '../api/routeContext/routeContext'

/**
 * The open `/api/events` streams and the events sent to them. Feature file
 * changes are merged into one `features-changed` event whose paths let a page
 * refetch only for its own feature.
 */
export function createApiEvents() {
  const clients = new Set<ServerResponse>()
  let debounce: NodeJS.Timeout | null = null
  // Every path that changed since the last broadcast. Changes are merged into
  // one event, and its paths let a page refetch only for its own feature.
  const pendingPaths = new Set<string>()
  let pendingSince = 0

  const broadcast = (event: ApiBroadcastEvent): void => {
    const payload = `data: ${JSON.stringify(event)}\n\n`
    for (const client of clients) {
      try {
        client.write(payload)
      } catch {
        clients.delete(client)
      }
    }
  }

  const scheduleBroadcast = (path: string): void => {
    if (path.includes('.agent-center/state.lock') || path.endsWith('.tmp')) return
    if (pendingPaths.size === 0) pendingSince = Date.now()
    pendingPaths.add(path)
    if (debounce) clearTimeout(debounce)
    // Wait for writes to settle, but never longer than a second, so a stream
    // of writes from a busy agent still reaches the UI.
    const waited = Date.now() - pendingSince
    debounce = setTimeout(
      () => {
        debounce = null
        const paths = [...pendingPaths]
        pendingPaths.clear()
        broadcast({ type: 'features-changed', path, paths, at: new Date().toISOString() })
      },
      Math.max(0, Math.min(120, 1000 - waited)),
    )
  }

  const close = (): void => {
    if (debounce) clearTimeout(debounce)
    debounce = null
    pendingPaths.clear()
  }

  return { clients, broadcast, scheduleBroadcast, close }
}
