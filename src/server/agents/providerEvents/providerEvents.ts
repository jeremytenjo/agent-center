import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import {
  agentPlanItemSchema,
  normalizeFileChanges,
  type AgentPlanItem,
  type ProviderActivity,
  type ProviderEvent,
} from '../../../schemas/providerEvent.schema'

type Input = Record<string, any>

/** Translate only fields the provider actually emitted. Session and transport stay with the runner. */
export function translateProviderEvent(props: {
  provider: AgentModelConfig['runtime']
  input: Input
}): { events: ProviderEvent[] } {
  const input = props.input
  if (props.provider !== 'codex') {
    if (input.type === 'text' && typeof input.text === 'string')
      return { events: [{ kind: 'message', text: input.text, mode: 'replace' }] }
    if (input.type === 'thinking' && typeof input.text === 'string')
      return { events: [{ kind: 'reasoning', text: input.text }] }
    if (input.type === 'plan' && Array.isArray(input.items))
      return {
        events: [
          {
            kind: 'plan',
            items: input.items.flatMap((item: unknown) => {
              const parsed = agentPlanItemSchema.safeParse(item)
              return parsed.success ? [parsed.data] : []
            }),
          },
        ],
      }
    if (input.type === 'tool_call' && input.callId != null)
      return {
        events: [
          {
            kind: 'activity',
            id: String(input.callId),
            type: 'mcpToolCall',
            server:
              props.provider === 'antigravity'
                ? 'Antigravity'
                : props.provider === 'claude'
                  ? 'Claude'
                  : 'DeepSeek',
            tool: input.tool ?? 'Tool',
            arguments: input.input,
            status: 'running',
          },
        ],
      }
    if (input.type === 'tool_result' && input.callId != null)
      return {
        events: [
          {
            kind: 'activity',
            id: String(input.callId),
            type: 'mcpToolCall',
            status: input.status === 'error' ? 'failed' : 'completed',
            result: input.result,
            error: input.error,
          },
        ],
      }
    if (input.type === 'status' && input.phase === 'step_start')
      return { events: [{ kind: 'turn', status: 'running' }] }
    if (
      input.type === 'final' &&
      ['completed', 'error', 'interrupted'].includes(input.reason?.kind)
    )
      return {
        events: [
          {
            kind: 'turn',
            status:
              input.reason.kind === 'completed'
                ? 'completed'
                : input.reason.kind === 'interrupted'
                  ? 'interrupted'
                  : 'failed',
            ...(input.reason?.error?.message
              ? { error: String(input.reason.error.message) }
              : {}),
          },
        ],
      }
    return { events: [] }
  }
  const method = input.method
  const params = input.params ?? {}
  if (method === 'item/agentMessage/delta' && typeof params.delta === 'string')
    return { events: [{ kind: 'message', mode: 'delta', text: params.delta }] }
  if (
    typeof method === 'string' &&
    method.endsWith('/requestApproval') &&
    input.id != null
  ) {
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
          id: String(input.id),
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
    const item = params.item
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
            : method === 'item/history'
              ? {}
              : { status: method === 'item/started' ? 'running' : 'completed' }),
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
  return { events: [] }
}

/** Merge lifecycle updates by provider item id, retaining the initial tool details. */
export function applyProviderEvents(props: {
  activities: ProviderActivity[]
  events: ProviderEvent[]
}): { activities: ProviderActivity[] } {
  const activities = [...props.activities]
  props.events.forEach((event) => {
    // One plan per turn: each update replaces the last instead of stacking cards.
    if (event.kind === 'plan') {
      const index = activities.findIndex((item) => item.kind === 'plan')
      const plan = { ...event, id: 'plan' }
      if (index < 0) activities.push(plan)
      else activities[index] = plan
      return
    }
    if (event.kind === 'reasoning') {
      const nextId =
        activities.reduce(
          (max, item) =>
            item.kind === 'reasoning'
              ? Math.max(max, Number(item.id.slice('reasoning-'.length)) || 0)
              : max,
          0,
        ) + 1
      activities.push({ ...event, id: `reasoning-${nextId}` })
    }
    // Complete narration blocks (not streamed deltas) keep the human in the loop
    // while the agent works; tool output stays inside the activity group.
    if (event.kind === 'message' && event.mode === 'replace') {
      const text = event.text.trim()
      const previous = [...activities].reverse().find((item) => item.kind === 'update')
      if (!text || (previous?.kind === 'update' && previous.text === text)) return
      const nextId =
        activities.reduce(
          (max, item) =>
            item.kind === 'update'
              ? Math.max(max, Number(item.id.slice('update-'.length)) || 0)
              : max,
          0,
        ) + 1
      activities.push({ kind: 'update', id: `update-${nextId}`, text })
      return
    }
    if (event.kind !== 'activity') return
    const index = activities.findIndex(
      (item) => item.kind === 'activity' && item.id === event.id,
    )
    if (index < 0) activities.push(event)
    else
      activities[index] = {
        ...activities[index],
        ...Object.fromEntries(
          Object.entries(event).filter(([, value]) => value !== undefined),
        ),
      } as ProviderActivity
  })
  // The plan is pinned in the UI, so long turns never trim it away.
  const plan = activities.find((item) => item.kind === 'plan')
  const rest = activities.filter((item) => item !== plan)
  return {
    activities: plan ? [...rest.slice(-199), plan] : rest.slice(-200),
  }
}

export function providerActivityItems(props: { activities: ProviderActivity[] }): {
  items: any[]
} {
  return {
    items: props.activities.map((activity) =>
      activity.kind === 'update'
        ? { id: activity.id, type: 'agentUpdate', text: activity.text }
        : activity.kind === 'plan'
          ? { id: activity.id, type: 'agentPlan', plan: activity.items }
          : activity.kind === 'reasoning'
            ? {
                id: activity.id,
                type: 'reasoning',
                summary: activity.text,
                content: activity.text,
              }
            : { ...activity, id: `provider-${activity.id}`, type: activity.type },
    ),
  }
}

/**
 * Collects the assistant text already streamed during a turn before it failed,
 * collapsing cumulative chunks and skipping text that only repeats the error.
 */
export function partialResponseText(props: {
  activities: ProviderActivity[]
  text?: string
  error?: string
}): { text: string } {
  const errorText = props.error?.trim() ?? ''
  const parts: string[] = []
  const push = (raw: string | undefined): void => {
    const trimmed = raw?.trim() ?? ''
    if (!trimmed) return
    if (errorText && trimmed === errorText) return
    const previous = parts.at(-1)
    if (previous === trimmed) return
    if (previous && trimmed.startsWith(previous)) {
      parts[parts.length - 1] = trimmed
      return
    }
    parts.push(trimmed)
  }
  props.activities.forEach((activity) => {
    if (activity.kind === 'update') push(activity.text)
  })
  push(props.text)
  return { text: parts.join('\n\n') }
}

/**
 * Builds the messages to record when a turn ends in an error, preserving any
 * assistant response already streamed before the failure.
 */
export function failedTurnMessages<
  T extends { role: 'agent' | 'error'; text: string },
>(props: {
  activities: ProviderActivity[]
  text?: string
  error: string
  errorMessage: T
  /** Skip preserving partial text when the failure replaces the whole turn (e.g. setup sign-in). */
  omitPartial?: boolean
}): { messages: ({ role: 'agent'; text: string } | T)[] } {
  const partial = props.omitPartial
    ? ''
    : partialResponseText({
        activities: props.activities,
        text: props.text,
        error: props.error,
      }).text
  return {
    messages: [
      ...(partial ? [{ role: 'agent' as const, text: partial }] : []),
      props.errorMessage,
    ],
  }
}

/** Project supported Codex history items through the same event boundary as live updates. */
export function normalizeCodexHistory(props: { history: any }): { history: any } {
  if (!Array.isArray(props.history?.turns)) return { history: props.history }
  return {
    history: {
      ...props.history,
      turns: props.history.turns.map((turn: any) => ({
        ...turn,
        items: Array.isArray(turn.items)
          ? turn.items.map((item: any) => {
              const events = translateProviderEvent({
                provider: 'codex',
                input: { method: 'item/history', params: { item } },
              }).events
              const activity = providerActivityItems({
                activities: applyProviderEvents({ activities: [], events }).activities,
              }).items[0]
              return activity ? { ...item, ...activity, id: item.id } : item
            })
          : turn.items,
      })),
    },
  }
}
