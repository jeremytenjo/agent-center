import type { AgentType } from '../../schemas/agentType.schema'

export type AgentTypeScope = 'global' | 'project'

/** How each built-in type is started and what it can touch. */
const builtInNotes: Record<string, string> = {
  'feature-agent':
    'Start it from a feature. It works on its own branch with the feature briefing and the Agent Center CLI, and cannot approve plans or merges. The model and effort above are the default; each agent can choose its own.',
  'setup-assistant':
    'Opens the Project setup conversation while a project is being set up, and can be started any time from New Agent. It cannot change feature definitions.',
  task: 'Start it from New Agent. It works in the project with the normal shell and file tools, and cannot change feature definitions.',
  'content-agent':
    'Every Content Studio post has its own Content Agent chat, with full access to that post. You can also start it from Explore in Content Studio’s Conversations source, or from New Agent. It cannot change feature definitions.',
  manager:
    'Start it from New Agent for planning and discussion. Each conversation keeps its own objective. Automatic delegation to implementation agents is not available yet, so it writes handoffs for you to pass on.',
}

/** How a type is started and what it can touch. */
export function agentTypeNote(props: { type: AgentType }): string {
  return (
    builtInNotes[props.type.id] ??
    'Start it from New Agent. It works in the project with the normal shell and file tools, and cannot change feature definitions.'
  )
}

/** The agent types list for a settings layer. */
export const agentTypesHref = (props: { scope: AgentTypeScope }): string =>
  props.scope === 'global' ? '#/settings/agent-types' : '#/agent-center/agent-types'

/** One agent type's page for a settings layer. */
export const agentTypeHref = (props: { scope: AgentTypeScope; id: string }): string =>
  `${agentTypesHref(props)}/${encodeURIComponent(props.id)}`
