import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { installQuestionBridge } from '../question-bridge/index.js'

const readPrompt = () => {
  const file = process.env.FM_AGENT_PROMPT_FILE
  if (file) {
    try {
      return readFileSync(join(file), 'utf8').trim()
    } catch {
      // Fall through to the inline prompt.
    }
  }
  return (process.env.FM_AGENT_PROMPT ?? '').trim()
}

/**
 * DSH host plugin for generic agent conversations. It injects the composed
 * conversation prompt as a system prompt section. It deliberately does not
 * add feature briefings or Feature Manager tools.
 */
export const inject = ['systemPrompt']

export function apply(ctx) {
  installQuestionBridge(ctx)
  const prompt = readPrompt()
  if (!prompt) return
  const typeName = (process.env.FM_AGENT_TYPE_NAME ?? '').trim()
  const conversationId = (process.env.FM_CONVERSATION_ID ?? '').trim()
  const header = [
    'You are in a general agent conversation started by the user in Agent Center.',
    typeName ? `Agent type: ${typeName}.` : '',
    conversationId ? `Conversation id: ${conversationId}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
  ctx.systemPrompt.section({
    name: 'agent-center:agent-context',
    order: 20,
    text: `${header}\n\n${prompt}`,
    interpolate: false,
  })
}
