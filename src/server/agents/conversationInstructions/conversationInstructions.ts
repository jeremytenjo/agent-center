import {
  CONTENT_AGENT_TYPE_ID,
  type AgentConversation,
} from '../../../schemas/agentType.schema'
import { buildAgentPrompt } from '../../../core/agents/agentPrompt/buildAgentPrompt'
import { resolveFeaturesRoot } from '../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { readEffectiveWritingStyleForRoot } from '../../../modules/content/core'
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
  /** What the conversation is about, such as its post. */
  subject?: AgentConversation['subject']
}): Promise<string> {
  const { featuresPath } = await resolveFeaturesRoot({ root: props.root })
  const basePrompt = buildAgentPrompt({
    profile: props.typeId === 'task' ? 'task' : 'general',
    typeName: props.typeName,
    typePrompt: props.systemPrompt,
    featuresPath,
  })
  const { capabilities } = resolveAgentCapabilities({})
  const writingStyle =
    props.typeId === CONTENT_AGENT_TYPE_ID
      ? await readEffectiveWritingStyleForRoot({ root: props.root })
      : null
  const writingStyleSection =
    writingStyle && writingStyle.prompt.trim()
      ? `Writing style (${writingStyle.source === 'project' ? 'project override' : 'global'}):\n${writingStyle.prompt.trim()}`
      : undefined
  return [
    appendCapabilityPrompts({ basePrompt, capabilities }).prompt,
    writingStyleSection,
    props.runtimeGuidance?.trim(),
    props.typeId === CONTENT_AGENT_TYPE_ID
      ? `Save each post in the project repository at \`content/posts/<slug>/index.md\`, with its media files beside \`index.md\`. For a feature-owned post, use \`${featuresPath}/<feature-id>/content/posts/<slug>/index.md\` with the same media layout. When editing an existing post, update its existing file in place.`
      : undefined,
    props.subject?.kind === 'post'
      ? `This conversation is about one post: the Content Studio post whose front matter id is \`${props.subject.contentId}\`. Find its index.md under a content/posts/ folder before you work on it. Keep its front matter \`status\` (\`draft\`, \`in-review\`, \`approved\`, \`scheduled\`, \`published\`, \`archived\`) up to date whenever the post's state changes — including setting \`status: published\` as soon as you publish it or the user confirms they published it.`
      : undefined,
  ]
    .filter(Boolean)
    .join('\n\n')
}
