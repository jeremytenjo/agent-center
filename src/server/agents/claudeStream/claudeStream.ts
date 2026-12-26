import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import type { AgentPlanItem } from '../../../schemas/providerEvent.schema'

export { isClaudeSignInFailure } from '../../../core/agents/claudeAccounts/claudeAccounts'

/**
 * Claude Code runs one headless process per turn, like the DeepSeek harness.
 * This adapter turns its `--output-format stream-json` lines into the per-turn
 * events the runners already handle (session, text, thinking, tool_call,
 * tool_result, plan, final), so Claude reuses the same job lifecycle, stop handling,
 * working-tree diffing, and scope checks.
 */
export type PerTurnEvent = {
  type?: string
  sessionId?: string
  phase?: string
  text?: string
  reason?: { kind?: string; error?: { message?: string } }
  callId?: string
  tool?: string
  input?: unknown
  status?: string
  result?: string
  error?: string
  items?: AgentPlanItem[]
}

/** Stored session ids carry the runtime so a model switch never resumes another CLI's session. */
const CLAUDE_SESSION_PREFIX = 'claude:'
const ANTIGRAVITY_SESSION_PREFIX = 'antigravity:'

export function claudeSessionId(stored: string | null | undefined): string | undefined {
  return stored?.startsWith(CLAUDE_SESSION_PREFIX)
    ? stored.slice(CLAUDE_SESSION_PREFIX.length) || undefined
    : undefined
}

export function storedClaudeSessionId(sessionId: string): string {
  return CLAUDE_SESSION_PREFIX + sessionId
}

export function storedPerTurnSessionId(props: {
  runtime: Exclude<AgentModelConfig['runtime'], 'codex'>
  sessionId: string
}): { sessionId: string } {
  if (props.runtime === 'claude')
    return { sessionId: storedClaudeSessionId(props.sessionId) }
  return {
    sessionId:
      props.runtime === 'antigravity'
        ? ANTIGRAVITY_SESSION_PREFIX + props.sessionId
        : props.sessionId,
  }
}

/** The DeepSeek harness only resumes its own sessions. */
export function dshSessionId(stored: string | null | undefined): string | undefined {
  return stored &&
    !stored.startsWith(CLAUDE_SESSION_PREFIX) &&
    !stored.startsWith(ANTIGRAVITY_SESSION_PREFIX)
    ? stored
    : undefined
}

/** The session the runtime can resume, or undefined to start fresh. */
export function resumableSessionId(props: {
  runtime: AgentModelConfig['runtime']
  stored: string | null | undefined
}): string | undefined {
  if (props.runtime === 'antigravity')
    return props.stored?.startsWith(ANTIGRAVITY_SESSION_PREFIX)
      ? props.stored.slice(ANTIGRAVITY_SESSION_PREFIX.length) || undefined
      : undefined
  return props.runtime === 'claude'
    ? claudeSessionId(props.stored)
    : dshSessionId(props.stored)
}

export function claudeTurnArgs(props: {
  model: string
  effort: string
  systemPromptFile: string
  sessionId?: string
  readOnly?: boolean
  addDirs?: string[]
  mcpConfigFile?: string
  /** Read turns as stream-json lines from stdin, so one process serves many turns. */
  streamInput?: boolean
}): string[] {
  return [
    '-p',
    ...(props.streamInput
      ? ['--input-format', 'stream-json', '--permission-prompt-tool', 'stdio']
      : []),
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    props.model,
    '--effort',
    props.effort,
    '--append-system-prompt-file',
    props.systemPromptFile,
    // Agents run with normal shell and file tools in their own workspace and
    // have no one to answer a prompt mid-turn, matching approvalPolicy never.
    ...(props.readOnly
      ? ['--permission-mode', 'plan']
      : ['--dangerously-skip-permissions']),
    ...(props.addDirs ?? []).flatMap((directory) => ['--add-dir', directory]),
    ...(props.mcpConfigFile ? ['--mcp-config', props.mcpConfigFile] : []),
    ...(props.sessionId ? ['--resume', props.sessionId] : []),
  ]
}

type ContentBlock = {
  type?: string
  text?: string
  thinking?: string
  id?: string
  name?: string
  input?: unknown
  tool_use_id?: string
  content?: unknown
  is_error?: boolean
}

const resultText = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (Array.isArray(content))
    return content
      .map((block: ContentBlock) => (typeof block?.text === 'string' ? block.text : ''))
      .filter(Boolean)
      .join('\n')
  return ''
}

const PLAN_STATUSES: AgentPlanItem['status'][] = ['pending', 'in_progress', 'completed']

/** Claude's `TodoWrite` input is the agent's checklist; anything malformed is dropped. */
const todoPlanItems = (input: unknown): AgentPlanItem[] | null => {
  const todos = (input as { todos?: unknown } | null)?.todos
  if (!Array.isArray(todos)) return null
  return todos.flatMap((todo) => {
    const status = PLAN_STATUSES.find((value) => value === todo?.status)
    const text = typeof todo?.content === 'string' ? todo.content.trim() : ''
    if (!status || !text) return []
    const activeText =
      typeof todo.activeForm === 'string' && todo.activeForm.trim()
        ? todo.activeForm.trim()
        : undefined
    return [{ text, status, ...(activeText ? { activeText } : {}) }]
  })
}

/**
 * Translate one stream-json line. `text` accumulates the assistant's visible
 * reply across messages so progress shows the latest output.
 */
export function translateClaudeLine(props: {
  line: Record<string, any>
  /** `planCallIds` keeps `TodoWrite` results out of the tool activity list. */
  state: { text: string; planCallIds?: Set<string> }
}): PerTurnEvent[] {
  const line = props.line
  const events: PerTurnEvent[] = []
  if (line.type === 'system' && line.subtype === 'init' && line.session_id) {
    events.push({ type: 'session', sessionId: String(line.session_id) })
    events.push({ type: 'status', phase: 'step_start' })
    return events
  }
  if (line.type === 'assistant') {
    const blocks: ContentBlock[] = Array.isArray(line.message?.content)
      ? line.message.content
      : []
    for (const block of blocks) {
      const planItems =
        block.type === 'tool_use' && block.name === 'TodoWrite'
          ? todoPlanItems(block.input)
          : null
      if (block.type === 'text' && block.text?.trim()) {
        props.state.text = block.text
        events.push({ type: 'text', text: block.text })
      } else if (block.type === 'thinking' && block.thinking?.trim()) {
        events.push({ type: 'thinking', text: block.thinking })
      } else if (block.id && planItems) {
        ;(props.state.planCallIds ??= new Set()).add(block.id)
        events.push({ type: 'plan', items: planItems })
      } else if (block.type === 'tool_use' && block.id) {
        events.push({
          type: 'tool_call',
          callId: block.id,
          tool: block.name ?? 'Tool',
          input: block.input,
        })
      }
    }
    return events
  }
  if (line.type === 'user') {
    const blocks: ContentBlock[] = Array.isArray(line.message?.content)
      ? line.message.content
      : []
    for (const block of blocks) {
      if (block.type !== 'tool_result' || !block.tool_use_id) continue
      if (props.state.planCallIds?.has(block.tool_use_id)) continue
      const text = resultText(block.content)
      events.push({
        type: 'tool_result',
        callId: block.tool_use_id,
        status: block.is_error ? 'error' : 'completed',
        ...(block.is_error ? { error: text } : { result: text }),
      })
    }
    return events
  }
  if (line.type === 'result') {
    const errorMessage =
      (typeof line.result === 'string' && line.result.trim()) ||
      (Array.isArray(line.errors) && line.errors.join('\n')) ||
      `Claude Code finished with ${String(line.subtype ?? 'an error')}.`
    const failed = line.is_error === true || line.subtype !== 'success'
    const text = failed
      ? props.state.text.trim() && props.state.text.trim() !== errorMessage.trim()
        ? props.state.text
        : ''
      : typeof line.result === 'string' && line.result.trim()
        ? line.result
        : props.state.text
    events.push({
      type: 'final',
      text,
      reason: failed
        ? {
            kind: 'error',
            error: { message: errorMessage },
          }
        : { kind: 'completed' },
    })
  }
  return events
}
