import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { HandoffCaller } from '../../../../schemas/handoff.schema'

/**
 * Per-conversation credentials for the agent-facing handoff tools.
 *
 * The runtime that launches a conversation's agent issues it a random secret,
 * scoped to one project root, one conversation, and one role. Only a hash is
 * kept, in this process's memory: a restarted runtime forgets every
 * credential, so an orphaned agent process loses its identity. The secret
 * reaches the conversation's own handoff MCP server as a file readable only
 * by this OS user (never as a command-line argument, which other processes
 * can list), and it is never written to transcripts, logs, or tool results.
 *
 * Threat model: this binds tool calls to the conversation the runtime started,
 * so an agent cannot act as another conversation through the tool interface
 * or by naming one in an argument. It is not a boundary against a process
 * that deliberately reads another agent's files as the same OS user; such a
 * process could equally edit the local database. See docs/agent-handoffs.md.
 */

type Entry = HandoffCaller & { root: string; file: string; token: string }

const state: {
  directory: string | null
  socketPath: string | null
  byHash: Map<string, Entry>
  byConversation: Map<string, Entry>
} = { directory: null, socketPath: null, byHash: new Map(), byConversation: new Map() }

const hash = (token: string): string => createHash('sha256').update(token).digest('hex')
const conversationKey = (props: { root: string; conversationId: string; role: string }) =>
  `${props.root}\u0000${props.conversationId}\u0000${props.role}`

/**
 * Turns the handoff tools on in this process: the runtime supervisor calls it
 * with its private directory and the socket its tool server listens on. A
 * process that never calls it issues no credentials, so its agents get no
 * handoff tools (fail closed).
 */
export function configureHandoffCredentials(props: {
  directory: string
  socketPath: string
}): void {
  mkdirSync(props.directory, { recursive: true, mode: 0o700 })
  state.directory = props.directory
  state.socketPath = props.socketPath
}

export function handoffToolSocket(): { socketPath: string | null } {
  return { socketPath: state.directory ? state.socketPath : null }
}

/**
 * The credential file of a conversation's role, issued on first use and
 * stable afterwards, so a warm agent process launched with it stays valid.
 */
export function issueHandoffCredential(props: {
  root: string
  conversationId: string
  role: HandoffCaller['role']
}): { file: string } | null {
  if (!state.directory) return null
  const key = conversationKey(props)
  const existing = state.byConversation.get(key)
  if (existing) return { file: existing.file }
  const token = randomBytes(32).toString('base64url')
  const file = join(state.directory, `${randomBytes(12).toString('hex')}.credential`)
  writeFileSync(file, token, { mode: 0o600, flag: 'wx' })
  const entry: Entry = {
    root: props.root,
    conversationId: props.conversationId,
    role: props.role,
    file,
    token,
  }
  state.byConversation.set(key, entry)
  state.byHash.set(hash(token), entry)
  return { file }
}

/** The caller a presented credential proves, for this project root only. */
export function verifyHandoffCredential(props: { root: string; token: string }): {
  caller: HandoffCaller | null
} {
  const entry = state.byHash.get(hash(props.token))
  if (!entry || entry.root !== props.root) return { caller: null }
  return { caller: { conversationId: entry.conversationId, role: entry.role } }
}

/** Ends every credential of a conversation, for example when it is archived or deleted. */
export function revokeHandoffCredentials(props: {
  root: string
  conversationId: string
  role?: HandoffCaller['role']
}): { revoked: number } {
  let revoked = 0
  state.byConversation.forEach((entry, key) => {
    if (
      entry.root !== props.root ||
      entry.conversationId !== props.conversationId ||
      (props.role && entry.role !== props.role)
    )
      return
    state.byConversation.delete(key)
    state.byHash.delete(hash(entry.token))
    rmSync(entry.file, { force: true })
    revoked++
  })
  return { revoked }
}

/** Forgets everything; the runtime calls it when it shuts down. */
export function clearHandoffCredentials(): void {
  state.byConversation.forEach((entry) => rmSync(entry.file, { force: true }))
  state.byConversation.clear()
  state.byHash.clear()
}
