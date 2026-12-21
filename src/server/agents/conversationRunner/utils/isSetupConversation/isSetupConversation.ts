import { SETUP_ASSISTANT_AGENT_TYPE_ID } from '../../../../../schemas/agentType.schema'

/** The built-in Project setup conversation, including legacy Task-typed ones. */
export function isSetupConversation(conversation: {
  title?: string
  typeId: string
}): boolean {
  return (
    conversation.title === 'Project setup' &&
    (conversation.typeId === SETUP_ASSISTANT_AGENT_TYPE_ID ||
      conversation.typeId === 'task')
  )
}
