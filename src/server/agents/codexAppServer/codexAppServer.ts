import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'

import type { ProviderEvent } from '../../../schemas/providerEvent.schema'
import { describeCodexTurnFailure } from '../runtimeFailures/runtimeFailures'
import { elicitationAcceptContent } from './mcpElicitation/mcpElicitation'

export type CodexRpcMessage = {
  id?: number | string
  method?: string
  params?: Record<string, any>
  result?: any
  error?: { message?: string }
}

export type CodexApproval = {
  id: string
  requestId: number | string
  kind: 'command' | 'file' | 'permissions' | 'mcp' | 'other'
  title: string
  command?: string
  cwd?: string
  reason?: string
  permissions?: Record<string, unknown>
  server?: string
  url?: string
  /** What an accepted MCP elicitation sends back. */
  content?: Record<string, unknown>
}

type PendingCall = {
  resolve: (result: any) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

/**
 * JSON-RPC over a Codex app server's stdio: requests time out after 30
 * seconds, responses settle them, and a failed process rejects them all.
 */
export function createCodexRpc(child: ChildProcessWithoutNullStreams) {
  let sequence = 0
  const pending = new Map<number, PendingCall>()
  const call = (method: string, params?: unknown): Promise<any> =>
    new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`Codex ${method} timed out.`))
      }, 30_000)
      pending.set(id, { resolve, reject, timer })
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`, (error) => {
        if (error) {
          clearTimeout(timer)
          pending.delete(id)
          reject(error)
        }
      })
    })
  const notify = (method: string, params: unknown = {}): void => {
    child.stdin.write(`${JSON.stringify({ method, params })}\n`)
  }
  /** Settles the call a response answers; false when the message is not a response. */
  const settleResponse = (message: CodexRpcMessage): boolean => {
    if (message.id === undefined || message.method || typeof message.id !== 'number')
      return false
    const entry = pending.get(message.id)
    if (!entry) return true
    clearTimeout(entry.timer)
    pending.delete(message.id)
    if (message.error)
      entry.reject(new Error(message.error.message ?? 'Codex request failed.'))
    else entry.resolve(message.result)
    return true
  }
  const rejectAll = (error: Error): void => {
    pending.forEach((entry) => {
      clearTimeout(entry.timer)
      entry.reject(error)
    })
    pending.clear()
  }
  return { call, notify, settleResponse, rejectAll }
}

/** Calls onMessage for each JSON line the app server writes, ignoring other output. */
export function readCodexMessages(props: {
  child: ChildProcessWithoutNullStreams
  onMessage: (message: CodexRpcMessage) => void
}): void {
  props.child.stderr.resume()
  createInterface({ input: props.child.stdout }).on('line', (line) => {
    let message: CodexRpcMessage
    try {
      message = JSON.parse(line) as CodexRpcMessage
    } catch {
      return
    }
    props.onMessage(message)
  })
}

/** Answers a server request this client does not handle. */
export function refuseCodexRequest(props: {
  child: ChildProcessWithoutNullStreams
  id: number | string
}): void {
  props.child.stdin.write(
    `${JSON.stringify({ id: props.id, error: { code: -32601, message: 'This client cannot approve this request.' } })}\n`,
  )
}

/** The pending approval for an app server's approval request. */
export function codexApproval(props: {
  message: CodexRpcMessage & { id: number | string }
  normalized: ProviderEvent[]
}): CodexApproval | undefined {
  const params = props.message.params ?? {}
  const approval = props.normalized.find((item) => item.kind === 'approval')
  if (approval?.kind !== 'approval') return undefined
  return {
    id: approval.id,
    requestId: props.message.id,
    kind: approval.approvalKind,
    title: approval.title,
    ...(approval.command ? { command: approval.command } : {}),
    ...(approval.cwd ? { cwd: approval.cwd } : {}),
    ...(approval.reason ? { reason: approval.reason } : {}),
    ...(params.permissions && typeof params.permissions === 'object'
      ? { permissions: params.permissions as Record<string, unknown> }
      : {}),
    ...(approval.server ? { server: approval.server } : {}),
    ...(approval.url ? { url: approval.url } : {}),
    ...(approval.approvalKind === 'mcp'
      ? {
          content: elicitationAcceptContent({ requestedSchema: params.requestedSchema }),
        }
      : {}),
  }
}

/** A completed turn's status and, when it did not complete, why. */
export function codexTurnOutcome(message: CodexRpcMessage): {
  status: string | undefined
  failure: string
} {
  const turn = message.params?.turn as
    | { status?: string; error?: { message?: string } }
    | undefined
  const status = turn?.status
  // Codex reports the reason a turn failed; keep it instead of a generic status.
  const failure = describeCodexTurnFailure({
    message:
      turn?.error?.message ??
      (typeof message.params?.error?.message === 'string'
        ? message.params.error.message
        : ''),
    status,
  })
  return { status, failure }
}

/** Initializes the app server and checks that its Codex account is signed in. */
export async function initializeCodexServer(props: {
  call: (method: string, params?: unknown) => Promise<any>
  notify: (method: string, params?: unknown) => void
  clientInfo: { name: string; title: string; version: string }
  signedOut: () => Error
}): Promise<void> {
  await props.call('initialize', { clientInfo: props.clientInfo, capabilities: {} })
  props.notify('initialized')
  const account = await props.call('account/read', { refreshToken: false })
  if (account?.requiresOpenaiAuth && !account.account) throw props.signedOut()
}
