import type { AgentModelConfig } from '../../../../../schemas/agentModel.schema'
import {
  agentPlanItemSchema,
  type ProviderEvent,
} from '../../../../../schemas/providerEvent.schema'

type Input = Record<string, any>

/** Translates a DeepSeek harness, Claude or Antigravity runtime line. */
export function translateHarnessEvent(props: {
  provider: Exclude<AgentModelConfig['runtime'], 'codex'>
  input: Input
}): { events: ProviderEvent[] } {
  const input = props.input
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
