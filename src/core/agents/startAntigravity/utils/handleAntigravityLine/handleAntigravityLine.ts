import type { z } from 'zod'
import type {
  AntigravityDecision,
  AntigravityPermission,
  AntigravityState,
} from '../../startAntigravity'
import {
  permissionOptions,
  rpcErrorMessage,
  rpcId,
  wireObject,
} from '../antigravityWire/antigravityWire'

type PendingCall = { resolve: (value: unknown) => void; reject: (error: Error) => void }

/**
 * Handles one line from the ACP process: session updates for the active
 * session, permission requests (refused unless the client can ask), other
 * client requests (unsupported) and responses to pending calls.
 */
export function handleAntigravityLine(props: {
  line: string
  state: AntigravityState
  processId: string
  pending: Map<number, PendingCall>
  permissions: Map<
    string,
    { approval: AntigravityPermission; options: z.infer<typeof permissionOptions> }
  >
  send: (message: Record<string, unknown>) => void
  respondToApproval: (answer: { id: string; decision: AntigravityDecision }) => {
    answered: boolean
  }
  onUpdate?: (update: Record<string, unknown>) => void
  onPermission?: (permission: AntigravityPermission) => void
  onQuestion?: (request: {
    id: string | number
    method: string
    questions: unknown[]
  }) => Promise<unknown>
  autoApprove?: (permission: AntigravityPermission) => boolean
}): void {
  const { line } = props
  let message: Record<string, unknown>
  try {
    message = wireObject.parse(JSON.parse(line))
  } catch {
    return
  }
  if (message.jsonrpc !== '2.0') return
  const params = wireObject.safeParse(message.params).data
  if (message.method === 'session/update') {
    const update = wireObject.safeParse(params?.update).data
    if (
      update &&
      props.state.activeSessionId &&
      params?.sessionId === props.state.activeSessionId
    )
      props.onUpdate?.(update)
    return
  }
  if (typeof message.method === 'string') {
    const id = rpcId.safeParse(message.id).data
    if (id === undefined) return
    if (message.method !== 'session/request_permission') {
      if (
        props.onQuestion &&
        Array.isArray(params?.questions) &&
        params.questions.length > 0
      ) {
        void props
          .onQuestion({ id, method: message.method, questions: params.questions })
          .then(
            (result) => props.send({ id, result }),
            (error) =>
              props.send({
                id,
                error: {
                  code: -32000,
                  message: error instanceof Error ? error.message : 'Question cancelled.',
                },
              }),
          )
        return
      }
      props.send({ id, error: { code: -32601, message: 'Client method not supported.' } })
      return
    }
    const tool = wireObject.safeParse(params?.toolCall).data
    const options = permissionOptions.safeParse(params?.options).data
    if (
      !props.onPermission ||
      props.state.stopping ||
      !props.state.activeSessionId ||
      params?.sessionId !== props.state.activeSessionId ||
      !tool ||
      !options
    ) {
      props.send({ id, result: { outcome: { outcome: 'cancelled' } } })
      return
    }
    const approval = toPermission({ id, tool, processId: props.processId })
    props.permissions.set(approval.id, { approval, options })
    if (props.autoApprove?.(approval)) {
      props.respondToApproval({ id: approval.id, decision: 'accept' })
      return
    }
    props.onPermission(approval)
    return
  }
  if (typeof message.id !== 'number') return
  const entry = props.pending.get(message.id)
  if (!entry) return
  props.pending.delete(message.id)
  const error = wireObject.safeParse(message.error).data
  if (error) entry.reject(new Error(rpcErrorMessage({ error })))
  else entry.resolve(message.result)
}

/** Describes a tool permission request in the shape the approval UI shows. */
function toPermission(props: {
  id: string | number
  tool: Record<string, unknown>
  processId: string
}): AntigravityPermission {
  const { tool } = props
  const input = wireObject.safeParse(tool.rawInput).data
  return {
    requestId: props.id,
    id: `antigravity:${props.processId}:${String(props.id)}`,
    method: 'session/request_permission',
    ...(typeof input?.command === 'string' ? { command: input.command } : {}),
    ...(typeof input?.cwd === 'string' ? { cwd: input.cwd } : {}),
    title:
      typeof tool.title === 'string' ? tool.title : 'Antigravity requested permission',
    kind:
      tool.kind === 'execute'
        ? 'command'
        : ['edit', 'delete', 'move'].includes(String(tool.kind))
          ? 'file'
          : 'other',
  }
}
