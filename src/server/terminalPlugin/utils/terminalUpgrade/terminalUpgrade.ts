import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

import type { TerminalConnection } from '../terminalSession/terminalSession'

const scriptParameter = (value: string | null): string | null =>
  value && /^[A-Za-z0-9:._-]{1,80}$/.test(value) ? value : null

const dimension = (value: string | null, fallback: number): number => {
  if (!value || !/^\d+$/.test(value)) return fallback
  const number = Number(value)
  return number >= 2 && number <= 500 ? number : fallback
}

/**
 * Validates a terminal socket's upgrade request: a local same-host origin,
 * session and workspace ids, and a workspace that resolves. Null refuses it.
 */
export async function parseTerminalUpgrade(props: {
  request: IncomingMessage
  url: URL
  root: string
  resolveWorkspaceRoot?: (id: string | null) => Promise<string>
}): Promise<TerminalConnection | null> {
  const { request, url } = props
  const id = url.searchParams.get('session')
  if (id && !/^[a-zA-Z0-9@._-]{1,120}$/.test(id)) return null
  let agentCenterUrl = ''
  try {
    const origin = new URL(request.headers.origin ?? '')
    if (
      origin.host !== request.headers.host ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)
    )
      return null
    agentCenterUrl = origin.origin
  } catch {
    return null
  }
  const workspaceId = url.searchParams.get('workspace')
  if (workspaceId && !/^[a-zA-Z0-9_-]{1,80}$/.test(workspaceId)) return null
  let cwd = props.root
  if (props.resolveWorkspaceRoot) {
    try {
      cwd = await props.resolveWorkspaceRoot(workspaceId)
    } catch {
      return null
    }
  }
  return {
    id: id ?? randomUUID(),
    persistent: Boolean(id),
    resumeOnly: url.searchParams.get('resume') === '1',
    cols: dimension(url.searchParams.get('cols'), 80),
    rows: dimension(url.searchParams.get('rows'), 24),
    cwd,
    preview: url.searchParams.get('preview') === '1',
    agentCenterUrl,
    workspaceId: workspaceId ?? 'main',
    script: scriptParameter(url.searchParams.get('script')),
    restart: url.searchParams.get('restart') === '1',
    fresh: url.searchParams.get('fresh') === '1',
  }
}
