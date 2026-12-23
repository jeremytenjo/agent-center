import { capitalizeName } from '../../../../../utils/lib/formatName/formatName'
import {
  FEATURE_AGENT_TYPE_ID,
  type AgentType,
} from '../../../../../schemas/agentType.schema'

export type AgentTypeCommandSpec = {
  id: string
  typeId: string
  label: string
  value: string
  isFeatureAgent: boolean
}

const isFeatureAgentType = (props: { type: AgentType }): boolean =>
  props.type.id === FEATURE_AGENT_TYPE_ID || props.type.requiresFeature

/**
 * Formats an agent type's display name as a command palette action label,
 * avoiding a duplicate "Agent" suffix when the name already ends with a role.
 */
export function agentTypeCommandLabel(props: { name: string }): { label: string } {
  const formatted = capitalizeName(props.name.trim())
  const hasRoleSuffix = /\b(agent|assistant)$/i.test(formatted)
  return {
    label: hasRoleSuffix ? `New ${formatted}` : `New ${formatted} Agent`,
  }
}

const toCommandSpec = (props: { type: AgentType }): AgentTypeCommandSpec => {
  const isFeatureAgent = isFeatureAgentType({ type: props.type })
  const { label } = agentTypeCommandLabel({ name: props.type.name })
  return {
    id: isFeatureAgent ? 'new-feature' : `new-agent-${props.type.id}`,
    typeId: props.type.id,
    label,
    value: `${label} ${props.type.name} ${props.type.id} new agent create start conversation${isFeatureAgent ? ' feature' : ''}`,
    isFeatureAgent,
  }
}

const fallbackFeatureAgentCommand: AgentTypeCommandSpec = {
  id: 'new-feature',
  typeId: FEATURE_AGENT_TYPE_ID,
  label: 'New Feature Agent',
  value: 'New Feature Agent feature-agent new agent create start conversation feature',
  isFeatureAgent: true,
}

/**
 * Builds command bar entries for every active agent type, ordering Task and
 * Feature Agent first to match the New Agent picker.
 */
export function buildAgentTypeCommands(props: { types: AgentType[] }): {
  commands: AgentTypeCommandSpec[]
} {
  const active = props.types.filter((type) => !type.archivedAt)
  const task = active.find((type) => type.id === 'task')
  const feature = active.find((type) => isFeatureAgentType({ type }))
  const remaining = active.filter(
    (type) => type.id !== 'task' && !isFeatureAgentType({ type }),
  )

  const commands: AgentTypeCommandSpec[] = [
    ...(task ? [toCommandSpec({ type: task })] : []),
    feature ? toCommandSpec({ type: feature }) : fallbackFeatureAgentCommand,
    ...remaining.map((type) => toCommandSpec({ type })),
  ]

  return { commands }
}
