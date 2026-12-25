import type { AgentConversationMessage } from '../../../../schemas/agentType.schema'

/**
 * Claude Code keeps sessions per config directory and working directory, so a
 * resume fails when the conversation's session was saved under another Claude
 * account or folder. The CLI then ends the turn with this error.
 */
export function isMissingClaudeSessionError(message: string | undefined): boolean {
  return Boolean(message && /No conversation found with session ID/i.test(message))
}

const MAX_CONTEXT_MESSAGES = 40
const MAX_CONTEXT_CHARACTERS = 60_000

/**
 * The message for a fresh session that replaces one Claude could not resume:
 * the earlier thread, newest messages kept when it is long, then the new
 * message. Error rows are left out; they are Agent Center's, not the chat's.
 */
export function freshSessionMessage(props: {
  messages: Pick<AgentConversationMessage, 'role' | 'text'>[]
  message: string
}): string {
  const lines: string[] = []
  let size = 0
  const history = props.messages.filter(
    (item) => item.role !== 'error' && item.text.trim(),
  )
  for (const item of history.slice(-MAX_CONTEXT_MESSAGES).reverse()) {
    const line = `${item.role === 'user' ? 'User' : 'Assistant'}: ${item.text.trim()}`
    if (size + line.length > MAX_CONTEXT_CHARACTERS) break
    lines.unshift(line)
    size += line.length
  }
  if (!lines.length) return props.message
  const omitted = history.length - lines.length
  return [
    'Your earlier session for this conversation could not be resumed, so this is a new session. The conversation so far, for context:',
    '<previous_conversation>',
    ...(omitted > 0 ? [`(${omitted} earlier messages omitted)`] : []),
    lines.join('\n\n'),
    '</previous_conversation>',
    '',
    'Continue the conversation by replying to this new message:',
    props.message,
  ].join('\n')
}
