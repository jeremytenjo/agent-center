import { getAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { isAgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  CONTENT_AGENT_TYPE_ID,
  CUSTOM_AGENT_CREATOR_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_ID,
  FEATURE_AGENT_TYPE_ID,
  MANAGER_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  type AgentConversation,
} from '../../../../schemas/agentType.schema'
import { SCHEDULED_AGENT_TYPE_ID } from '../../../scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import { invalidTransition, notFound, rejected } from '../utils/handoffStore'

/**
 * A Manager is identified by the canonical built-in type identity the
 * conversation snapshotted at creation: never by its title, type name, prompt,
 * or any label a caller supplies.
 */
export function isManagerConversation(props: {
  conversation: Pick<AgentConversation, 'typeId' | 'typeBuiltIn'>
}): { manager: boolean } {
  return {
    manager:
      props.conversation.typeId === MANAGER_AGENT_TYPE_ID &&
      props.conversation.typeBuiltIn === true,
  }
}

/** Built-in types that are not ordinary implementation destinations. */
const ineligibleBuiltInTypes = new Set([
  FEATURE_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  CONTENT_AGENT_TYPE_ID,
  MANAGER_AGENT_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_ID,
  CUSTOM_AGENT_CREATOR_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_ID,
  SCHEDULED_AGENT_TYPE_ID,
])

/** Reads a conversation of this project, or null when it no longer exists. */
async function readConversation(props: {
  root: string
  conversationId: string
}): Promise<AgentConversation | null> {
  try {
    return await getAgentConversation({ root: props.root, id: props.conversationId })
  } catch (error) {
    if (isAgentCenterError(error) && error.code === ERROR_CODES.selectionNotFound)
      return null
    throw error
  }
}

/**
 * The originating Manager conversation. Conversations are read from this
 * project's root only, so another project's conversation is never found. An
 * archived Manager keeps its history but cannot start, dispatch, revise, or
 * retry work; unarchiving it is the human's way back.
 */
export async function requireManagerConversation(props: {
  root: string
  conversationId: string
}): Promise<{ conversation: AgentConversation }> {
  const conversation = await readConversation(props)
  if (!conversation)
    throw notFound(
      'The Manager conversation no longer exists in this project, so it cannot coordinate new work.',
    )
  if (!isManagerConversation({ conversation }).manager)
    throw rejected(
      'Only a conversation started from the built-in Manager type can originate initiatives and handoffs.',
    )
  if (conversation.archivedAt)
    throw invalidTransition(
      'This Manager conversation is archived, so it cannot start or continue autonomous work. Unarchive it first.',
    )
  return { conversation }
}

/** The caller must be the Manager that owns the initiative or handoff it names. */
export function assertOwnedByCaller(props: {
  callerConversationId: string
  managerConversationId: string
}): void {
  if (props.callerConversationId !== props.managerConversationId)
    throw notFound('No initiative or handoff with this id belongs to this Manager.')
}

/**
 * An implementation destination: an existing, unarchived conversation of this
 * project that runs ordinary repository work. Task conversations are the
 * default; custom types qualify too. Managers, feature agents, and the other
 * specialized built-ins do not.
 */
export async function requireDestinationConversation(props: {
  root: string
  conversationId: string
  managerConversationId: string
}): Promise<{ conversation: AgentConversation }> {
  if (props.conversationId === props.managerConversationId)
    throw rejected('A Manager cannot hand work off to its own conversation.')
  const conversation = await readConversation(props)
  if (!conversation)
    throw notFound('The destination conversation does not exist in this project.')
  if (conversation.archivedAt)
    throw rejected('An archived conversation cannot receive new implementation work.')
  if (conversation.typeId === MANAGER_AGENT_TYPE_ID)
    throw rejected('A Manager conversation cannot be an implementation destination.')
  if (
    ineligibleBuiltInTypes.has(conversation.typeId) ||
    (conversation.typeBuiltIn && conversation.typeId !== 'task')
  )
    throw rejected(
      `${conversation.typeName} conversations are not implementation destinations. Use a Task or custom agent conversation.`,
    )
  return { conversation }
}
