import type { FeatureAgentMessage } from '../../../../../schemas/state.schema'
import { randomUUID } from 'node:crypto'

export const emptyThreadError = (message: string): boolean =>
  message.includes('list_turns is not supported yet')

type ThreadItem = {
  id?: string
  type?: string
  text?: string
  content?: { type?: string; text?: string }[]
}

const itemText = (item: ThreadItem): string =>
  typeof item.text === 'string'
    ? item.text
    : (item.content ?? [])
        .filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join('\n')

export const transcriptFromItems = (items: ThreadItem[]): FeatureAgentMessage[] =>
  items
    .filter(
      (item) =>
        item.type === 'userMessage' ||
        item.type === 'agentMessage' ||
        item.type === 'errorMessage',
    )
    .map((item) => ({
      id: item.id ?? randomUUID(),
      providerItem: true,
      role:
        item.type === 'userMessage'
          ? 'user'
          : item.type === 'errorMessage'
            ? 'error'
            : 'agent',
      text: itemText(item).slice(0, 40_000),
      createdAt: new Date().toISOString(),
    }))

export const handoffText = (messages: FeatureAgentMessage[]): string =>
  messages
    .map(
      (message) =>
        `${message.role === 'user' ? 'User' : message.role === 'agent' ? 'Assistant' : 'Error'}: ${message.text}`,
    )
    .join('\n\n')
    .slice(-30_000)

export const withAgentMessages = (
  history: any,
  messages?: FeatureAgentMessage[],
): any => {
  if (!messages?.length) return history
  const items = messages.map((message) => ({
    id: message.id,
    type:
      message.role === 'user'
        ? 'userMessage'
        : message.role === 'agent'
          ? 'agentMessage'
          : 'errorMessage',
    text: message.text,
    ...(message.answers?.length ? { answers: message.answers } : {}),
  }))
  const turns = Array.isArray(history?.turns) ? history.turns : []
  return { ...history, turns: [{ items }, ...turns] }
}
