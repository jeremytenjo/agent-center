import { startAntigravity } from '../../../core/agents/startAntigravity/startAntigravity'
import type { ProviderEvent } from '../../../schemas/providerEvent.schema'
import type { PerTurnEvent } from '../claudeStream/claudeStream'
import {
  awaitQuestionFileAnswer,
  parseStructuredQuestions,
} from '../claudeStream/claudeQuestionBridge/claudeQuestionBridge'
import type { AgentMcpServerSpec } from '../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { HANDOFF_MCP_SERVER_NAME } from '../../../modules/handoffs/server/handoffCapability/handoffCapability'

/**
 * Antigravity asks before every MCP tool call. Agent Center's own handoff
 * tools are bound to this conversation by its credential and can only read
 * its assignment or record its report, so asking the person would only stall
 * the handoff. Every other tool still asks.
 */
export function isAgentCenterHandoffTool(props: {
  title: string
  mcpServers: AgentMcpServerSpec[] | undefined
}): boolean {
  if (!props.mcpServers?.some((server) => server.name === HANDOFF_MCP_SERVER_NAME))
    return false
  return new RegExp(`^Run mcp_${HANDOFF_MCP_SERVER_NAME}_[a-z_]+$`).test(props.title)
}

function createAntigravityQuestionHandler(props: {
  directory: string | undefined
  signal: AbortSignal
}) {
  if (!props.directory) return undefined
  const directory = props.directory
  return async (request: { questions: unknown[] }) => {
    const { question } = parseStructuredQuestions({ rawQuestions: request.questions })
    if (!question) throw new Error('No valid questions were provided.')
    const { answer } = await awaitQuestionFileAnswer({
      directory,
      question,
      signal: props.signal,
    })
    return answer
  }
}

function handleAntigravityUpdate(props: {
  update: Record<string, unknown>
  state: { text: string; thinking: string }
  onEvent: (event: PerTurnEvent) => void
}): void {
  const { update, state } = props
  const content = update.content as { type?: unknown; text?: unknown } | undefined
  switch (update.sessionUpdate) {
    case 'agent_message_chunk':
      if (content?.type === 'text' && typeof content.text === 'string') {
        state.text += content.text
        props.onEvent({ type: 'text', text: state.text })
      }
      break
    case 'agent_thought_chunk':
      if (content?.type === 'text' && typeof content.text === 'string') {
        state.thinking += content.text
        props.onEvent({ type: 'thinking', text: state.thinking })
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
}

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
  const turnState = { text: '', thinking: '' }
  let stopped = false
  const questionAbort = new AbortController()
  const onQuestion = createAntigravityQuestionHandler({
    directory: props.env.AC_QUESTION_DIR,
    signal: questionAbort.signal,
  })
  const client = startAntigravity({
    command: props.command,
    cwd: props.cwd,
    env: props.env,
    addDirs: props.addDirs,
    sandbox: Boolean(props.readOnly),
    skipPermissions: !props.readOnly,
    // Non-read-only agent turns auto-approve tool permissions, matching Claude
    // (`--dangerously-skip-permissions`) and Codex (`approvalPolicy: 'never'`).
    autoApprove: () => !props.readOnly,
    onQuestion,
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
    onUpdate: (update) =>
      handleAntigravityUpdate({ update, state: turnState, onEvent: props.onEvent }),
  })
  return {
    child: client.child,
    approval: client.approval,
    respondToApproval: client.respondToApproval,
    stop: () => {
      stopped = true
      questionAbort.abort()
      client.stop()
    },
    end: () => {
      questionAbort.abort()
      client.close()
    },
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
        props.onEvent({ type: 'final', text: turnState.text, reason })
      } catch (error) {
        props.onEvent({
          type: 'final',
          text: turnState.text,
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
