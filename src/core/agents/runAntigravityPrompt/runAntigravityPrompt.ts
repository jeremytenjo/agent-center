import type { AgentModelConnection } from '../agentModelSettings/agentModelSettings'
import { startAntigravity } from '../startAntigravity/startAntigravity'

export async function runAntigravityPrompt(props: {
  root: string
  model: string
  effort?: string
  connection: AgentModelConnection
  prompt: string
  timeoutMs?: number
}): Promise<{ text: string }> {
  let text = ''
  const client = startAntigravity({
    command: props.connection.command,
    cwd: props.root,
    env: props.connection.env,
    onUpdate: (update) => {
      const content = update.content as { type?: unknown; text?: unknown } | undefined
      if (
        update.sessionUpdate === 'agent_message_chunk' &&
        content?.type === 'text' &&
        typeof content.text === 'string'
      )
        text += content.text
    },
  })
  try {
    const { session } = await client.openSession({})
    await client.configure({
      session,
      model: props.model,
      effort: props.effort,
      readOnly: true,
    })
    const { result } = await client.prompt({
      sessionId: session.sessionId,
      text: props.prompt,
      timeout: props.timeoutMs ?? 120_000,
    })
    if (result.stopReason !== 'end_turn' || !text.trim())
      throw new Error(
        `Antigravity did not return a complete response (${result.stopReason}).`,
      )
    return { text }
  } finally {
    await client.close()
  }
}
