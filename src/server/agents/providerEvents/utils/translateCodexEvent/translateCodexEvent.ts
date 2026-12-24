import {
  normalizeFileChanges,
  type AgentPlanItem,
  type ProviderEvent,
} from '../../../../../schemas/providerEvent.schema'

import { MCP_ELICITATION_METHOD } from '../../../codexAppServer/mcpElicitation/mcpElicitation'

type Input = Record<string, any>

/** Translates a Codex app-server notification or request. */
export function translateCodexEvent(props: { input: Input }): {
  events: ProviderEvent[]
} {
  const input = props.input
  const method = input.method
  const params = input.params ?? {}
  if (method === 'item/agentMessage/delta' && typeof params.delta === 'string')
    return { events: [{ kind: 'message', mode: 'delta', text: params.delta }] }
  if (
    typeof method === 'string' &&
    method.endsWith('/requestApproval') &&
    input.id != null
  ) {
    return codexApproval({ method, params, id: input.id })
  }
  if (method === MCP_ELICITATION_METHOD && input.id != null)
    return mcpElicitationApproval({ params, id: input.id })
  if (method === 'turn/plan/updated' && Array.isArray(params.plan))
    return {
      events: [
        {
          kind: 'plan',
          items: params.plan.flatMap((step: Input): AgentPlanItem[] => {
            const text = typeof step?.step === 'string' ? step.step.trim() : ''
            const status =
              step?.status === 'inProgress' || step?.status === 'in_progress'
                ? 'in_progress'
                : step?.status === 'completed'
                  ? 'completed'
                  : step?.status === 'pending'
                    ? 'pending'
                    : undefined
            return text && status ? [{ text, status }] : []
          }),
        },
      ],
    }
  if (method === 'turn/started') return { events: [{ kind: 'turn', status: 'running' }] }
  if (method === 'turn/completed') {
    const status = params.turn?.status
    if (!['completed', 'failed', 'interrupted'].includes(status)) return { events: [] }
    return {
      events: [
        {
          kind: 'turn',
          status:
            status === 'completed'
              ? 'completed'
              : status === 'interrupted'
                ? 'interrupted'
                : 'failed',
          ...(params.turn?.error?.message
            ? { error: String(params.turn.error.message) }
            : {}),
        },
      ],
    }
  }
  if (
    method === 'item/started' ||
    method === 'item/completed' ||
    method === 'item/history'
  ) {
    return codexItemActivity({ method, item: params.item })
  }
  return { events: [] }
}

function codexApproval(props: { method: string; params: Input; id: unknown }): {
  events: ProviderEvent[]
} {
  const { method, params } = props
  const approvalKind = method.includes('commandExecution')
    ? 'command'
    : method.includes('fileChange')
      ? 'file'
      : method.includes('permissions')
        ? 'permissions'
        : 'other'
  const reason =
    typeof params.reason === 'string' && params.reason.trim()
      ? params.reason.trim()
      : undefined
  return {
    events: [
      {
        kind: 'approval',
        id: String(props.id),
        approvalKind,
        title:
          reason ??
          (approvalKind === 'command'
            ? 'Run a command'
            : approvalKind === 'file'
              ? 'Approve file changes'
              : 'Approval needed'),
        ...(typeof params.command === 'string' ? { command: params.command } : {}),
        ...(typeof params.cwd === 'string' ? { cwd: params.cwd } : {}),
        ...(reason ? { reason } : {}),
      },
    ],
  }
}

/** An MCP server's request for the person's confirmation, as an approval. */
function mcpElicitationApproval(props: { params: Input; id: unknown }): {
  events: ProviderEvent[]
} {
  const { params } = props
  const server =
    typeof params.serverName === 'string' && params.serverName.trim()
      ? params.serverName.trim()
      : undefined
  const message = typeof params.message === 'string' ? params.message.trim() : ''
  return {
    events: [
      {
        kind: 'approval',
        id: String(props.id),
        approvalKind: 'mcp',
        title: server ? `${server} needs your confirmation` : 'Confirmation needed',
        ...(message ? { reason: message } : {}),
        ...(server ? { server } : {}),
        ...(params.mode === 'url' && typeof params.url === 'string'
          ? { url: params.url }
          : {}),
      },
    ],
  }
}

function codexItemActivity(props: { method: string; item: any }): {
  events: ProviderEvent[]
} {
  const item = props.item
  if (
    !item ||
    typeof item.id !== 'string' ||
    !['mcpToolCall', 'commandExecution', 'fileChange', 'webSearch'].includes(item.type)
  )
    return { events: [] }
  return {
    events: [
      {
        kind: 'activity',
        id: item.id,
        type: item.type,
        ...(item.status
          ? { status: item.status }
          : props.method === 'item/history'
            ? {}
            : { status: props.method === 'item/started' ? 'running' : 'completed' }),
        ...(item.server ? { server: item.server } : {}),
        ...(item.tool ? { tool: item.tool } : {}),
        ...(item.arguments !== undefined ? { arguments: item.arguments } : {}),
        ...(item.result !== undefined ? { result: item.result } : {}),
        ...(item.error !== undefined ? { error: item.error } : {}),
        ...(item.command ? { command: item.command } : {}),
        ...(item.cwd ? { cwd: item.cwd } : {}),
        ...(Array.isArray(item.changes)
          ? { changes: normalizeFileChanges(item.changes) }
          : {}),
        ...(item.query ? { query: item.query } : {}),
      },
    ],
  }
}
