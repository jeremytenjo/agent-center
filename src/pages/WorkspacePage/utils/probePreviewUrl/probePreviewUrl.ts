import type { PortConflict } from '@agent-center/modules/workspace/ui/PortConflictNotice/PortConflictNotice'
import { apiGet } from '@agent-center/utils/api/api/api'

const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]', '::1', '0.0.0.0'])

export type PreviewPortProbeResponse = {
  port: number
  listening?: boolean
  owner: PortConflict['owner'] | null
  sameProject: boolean
  freePort: number | null
}

export type PreviewProbeResult = {
  running: boolean
  conflict: PortConflict | null
}

const isLocalHttpUrl = (props: { url: string }): boolean => {
  try {
    const parsed = new URL(props.url)
    return (
      ['http:', 'https:'].includes(parsed.protocol) && localHosts.has(parsed.hostname)
    )
  } catch {
    return false
  }
}

/**
 * Checks whether a preview URL is already being served. For local URLs, asks
 * the server to probe the port directly so an already-open dev server (for
 * example a server started outside Agent Center or slow to answer `GET /`) is
 * detected immediately instead of hanging on a browser `fetch`.
 */
export async function probePreviewUrl(props: {
  url: string
  checksOwner: boolean
  signal?: AbortSignal
  getPortStatus?: (params: {
    path: string
    signal?: AbortSignal
  }) => Promise<PreviewPortProbeResponse>
  fetchUrl?: typeof fetch
}): Promise<PreviewProbeResult> {
  const fetchUrl = props.fetchUrl ?? fetch
  if (isLocalHttpUrl({ url: props.url })) {
    const getPortStatus =
      props.getPortStatus ??
      ((params: { path: string; signal?: AbortSignal }) =>
        apiGet<PreviewPortProbeResponse>(params))
    try {
      const status = await getPortStatus({
        path: `/api/project/preview-port?url=${encodeURIComponent(props.url)}`,
        signal: props.signal,
      })
      const running = status.listening === true || Boolean(status.owner)
      if (!running) {
        return { running: false, conflict: null }
      }
      const conflict =
        props.checksOwner && status.owner && !status.sameProject
          ? { port: status.port, owner: status.owner, freePort: status.freePort }
          : null
      return { running: true, conflict }
    } catch (error) {
      if (props.signal?.aborted) throw error
      // Fall through to a direct browser fetch if the API probe is unavailable.
    }
  }
  try {
    await fetchUrl(props.url, { mode: 'no-cors', signal: props.signal })
    return { running: true, conflict: null }
  } catch (error) {
    if (props.signal?.aborted) throw error
    return { running: false, conflict: null }
  }
}
