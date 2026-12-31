import { createHash } from 'node:crypto'
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { projectDataDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'

/**
 * Which running agents have used computer use (the `agent-center-computer`
 * MCP server) during their current run. A project server marks an agent when
 * its runtime reports a call to that server and clears the mark when the run
 * settles; the desktop menu bar reads the marks beside the run journals.
 */
export type ComputerUseMarker = { agentId: string; at: string }

const directory = (root: string): string =>
  join(projectDataDirectory({ root }), 'agent-runtime', 'computer-use')

const markerFile = (root: string, agentId: string): string =>
  join(
    directory(root),
    `${createHash('sha256').update(agentId).digest('hex').slice(0, 24)}.json`,
  )

/**
 * Whether a tool call goes to the computer use server. Codex reports the
 * server by name (`agent_center_computer` in its config); Claude and the
 * DeepSeek harness put it in the tool name (`mcp__agent-center-computer__click`).
 * Antigravity reports a tool title that may leave the server out, so the
 * server's own tool names count too: every computer use run starts with
 * `list_apps` or `get_app_state`.
 */
export function isComputerUseCall(props: { server?: string; tool?: string }): boolean {
  const text = `${props.server ?? ''} ${props.tool ?? ''}`
  return (
    /agent[-_]center[-_]computer/i.test(text) ||
    /(^|[^a-z_])(list_apps|get_app_state|perform_secondary_action)([^a-z_]|$)/i.test(
      props.tool ?? '',
    )
  )
}

export function markComputerUse(props: {
  root: string
  agentId: string
  now?: Date
}): void {
  const file = markerFile(props.root, props.agentId)
  const marker: ComputerUseMarker = {
    agentId: props.agentId,
    at: (props.now ?? new Date()).toISOString(),
  }
  mkdirSync(directory(props.root), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, JSON.stringify(marker), { mode: 0o600 })
  renameSync(temporary, file)
}

export function clearComputerUse(props: { root: string; agentId: string }): void {
  rmSync(markerFile(props.root, props.agentId), { force: true })
}

/** The agent's mark, if it has one. */
export function readComputerUseMarker(props: {
  root: string
  agentId: string
}): ComputerUseMarker | undefined {
  try {
    const parsed = JSON.parse(
      readFileSync(markerFile(props.root, props.agentId), 'utf8'),
    ) as Partial<ComputerUseMarker>
    return parsed.agentId === props.agentId && typeof parsed.at === 'string'
      ? { agentId: parsed.agentId, at: parsed.at }
      : undefined
  } catch {
    return undefined
  }
}

/** Whether any agent in the project has a mark (cheap: one directory listing). */
export function hasComputerUseMarkers(props: { root: string }): boolean {
  try {
    return readdirSync(directory(props.root)).some((file) => file.endsWith('.json'))
  } catch {
    return false
  }
}
