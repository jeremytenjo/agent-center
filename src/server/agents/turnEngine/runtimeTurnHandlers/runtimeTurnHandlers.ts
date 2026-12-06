import type { ClaudeTurnHandlers } from '../../claudeProcessPool/createClaudeProcessPool'
import { translateClaudeLine } from '../../claudeStream/claudeStream'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'

/** One event from a runtime's JSON stream, after Claude lines are translated. */
export type RuntimeTurnEvent = {
  type?: string
  sessionId?: string
  phase?: string
  text?: string
  callId?: string
  tool?: string
  input?: unknown
  status?: string
  result?: string
  error?: string
  reason?: { kind?: string; error?: { message?: string } }
}

/**
 * The stream handlers every CLI turn uses: Claude's stream-json is translated
 * to the shared event shape, the DeepSeek harness already speaks it, and the
 * last 4 KB of stderr are kept for the exit message. What a turn does with an
 * event, an error or an exit stays with the runner that started it.
 */
export function createRuntimeTurnHandlers(props: {
  runtime: AgentModelConfig['runtime']
  onEvent: (event: RuntimeTurnEvent) => void
  onError: (error: Error) => void
  onExit: (exit: { code: number | null; stderr: string }) => void
}): { handlers: ClaudeTurnHandlers } {
  let stderr = ''
  const claudeState = { text: '' }
  return {
    handlers: {
      line: (parsed) => {
        if (props.runtime === 'claude')
          translateClaudeLine({ line: parsed, state: claudeState }).forEach((event) =>
            props.onEvent(event as RuntimeTurnEvent),
          )
        else props.onEvent(parsed as RuntimeTurnEvent)
      },
      stderr: (chunk) => {
        stderr = (stderr + chunk).slice(-4000)
      },
      error: (error) => props.onError(error),
      exit: (code) => props.onExit({ code, stderr }),
    },
  }
}
