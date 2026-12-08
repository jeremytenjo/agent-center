import { buildAgentPrompt } from '../../../core/agents/agentPrompt/buildAgentPrompt'
import { resolveFeaturesRoot } from '../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import {
  appendCapabilityPrompts,
  resolveAgentCapabilities,
} from '../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

/**
 * The full instructions a conversation of an agent type runs with: Agent
 * Center's base rules, the type's prompt, and the enabled capabilities. The
 * conversation runner and the agent type page share it so the page shows
 * exactly what an agent receives.
 */
export async function conversationInstructions(props: {
  root: string
  typeId: string
  typeName: string
  systemPrompt: string
  /** Runtime guidance that overrides the snapshot, such as the current handoff tools. */
  runtimeGuidance?: string | null
}): Promise<string> {
  const { featuresPath } = await resolveFeaturesRoot({ root: props.root })
  const basePrompt = buildAgentPrompt({
    profile: props.typeId === 'task' ? 'task' : 'general',
    typeName: props.typeName,
    typePrompt: props.systemPrompt,
    featuresPath,
  })
  const { capabilities } = resolveAgentCapabilities({})
  return [
    appendCapabilityPrompts({ basePrompt, capabilities }).prompt,
    props.runtimeGuidance?.trim(),
  ]
    .filter(Boolean)
    .join('\n\n')
}
