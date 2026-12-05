import { startAntigravity } from '../../../core/agents/startAntigravity/startAntigravity'
import type { ProviderEvent } from '../../../schemas/providerEvent.schema'
import type { PerTurnEvent } from '../claudeStream/claudeStream'
import type { AgentMcpServerSpec } from '../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

export function antigravityTurn(props: {
  command: string
  cwd: string
  env: NodeJS.ProcessEnv
  addDirs?: string[]
  sessionId?: string
  model: string
  effort?: string
  readOnly?: boolean
  systemPrompt: string
  message: string
  mcpServers?: AgentMcpServerSpec[]
  onEvent: (event: PerTurnEvent) => void
  onApproval: (event: Extract<ProviderEvent, { kind: 'approval' }>) => void
}) {
  let text = ''
  let thinking = ''
  let stopped = false
  const client = startAntigravity({
    command: props.command,
    cwd: props.cwd,
    env: props.env,
    addDirs: props.addDirs,
    onPermission: props.readOnly
      ? undefined
      : (approval) =>
          props.onApproval({
            kind: 'approval',
            id: approval.id,
            approvalKind: approval.kind,
            title: approval.title,
            command: approval.command,
            cwd: approval.cwd,
          }),
    onUpdate: (update) => {
      const content = update.content as { type?: unknown; text?: unknown } | undefined
      switch (update.sessionUpdate) {
        case 'agent_message_chunk':
          if (content?.type === 'text' && typeof content.text === 'string') {
            text += content.text
            props.onEvent({ type: 'text', text })
          }
          break
        case 'agent_thought_chunk':
          if (content?.type === 'text' && typeof content.text === 'string') {
            thinking += content.text
            props.onEvent({ type: 'thinking', text: thinking })
          }
          break
        case 'plan':
          if (Array.isArray(update.entries))
            props.onEvent({
              type: 'plan',
              items: update.entries.map((entry) => ({
                text: entry?.content,
                status: entry?.status,
              })),
            })
          break
        case 'tool_call':
        case 'tool_call_update':
          if (typeof update.toolCallId !== 'string') break
          if (update.sessionUpdate === 'tool_call' || typeof update.title === 'string')
            props.onEvent({
              type: 'tool_call',
              callId: update.toolCallId,
              tool: typeof update.title === 'string' ? update.title : undefined,
              input: update.rawInput,
            })
          if (update.status === 'completed' || update.status === 'failed')
            props.onEvent({
              type: 'tool_result',
              callId: update.toolCallId,
              status: update.status === 'failed' ? 'error' : 'completed',
              result: typeof update.rawOutput === 'string' ? update.rawOutput : undefined,
            })
          break
      }
    },
  })
  return {
    child: client.child,
    approval: client.approval,
    respondToApproval: client.respondToApproval,
    stop: () => {
      stopped = true
      client.stop()
    },
    end: client.close,
    run: async () => {
      try {
        const { session } = await client.openSession({
          sessionId: props.sessionId,
          systemPrompt: props.systemPrompt,
          mcpServers: props.mcpServers,
        })
        if (stopped) throw new Error('Stopped by user.')
        await client.configure({
          session,
          model: props.model,
          effort: props.effort,
          readOnly: props.readOnly,
        })
        if (stopped) throw new Error('Stopped by user.')
        props.onEvent({ type: 'session', sessionId: session.sessionId })
        props.onEvent({ type: 'status', phase: 'step_start' })
        const { result } = await client.prompt({
          sessionId: session.sessionId,
          text: props.message,
        })
        const reason =
          stopped || result.stopReason === 'cancelled'
            ? { kind: 'interrupted' }
            : result.stopReason === 'end_turn'
              ? { kind: 'completed' }
              : {
                  kind: 'error',
                  error: { message: `Antigravity stopped with ${result.stopReason}.` },
                }
        props.onEvent({ type: 'final', text, reason })
      } catch (error) {
        props.onEvent({
          type: 'final',
          text,
          reason: stopped
            ? { kind: 'interrupted' }
            : {
                kind: 'error',
                error: {
                  message: error instanceof Error ? error.message : String(error),
                },
              },
        })
      } finally {
        await client.close()
      }
    },
  }
}
