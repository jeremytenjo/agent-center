import {
  generalAgentExclusion,
  TASK_AGENT_BASE,
  taskAgentBoundary,
} from '../agentProfiles/agentProfiles'

/**
 * The read-only instructions every generic agent conversation starts with.
 * The editable type prompt is appended after this block. Feature Manager keeps
 * its own generated briefing path in buildFeatureBriefing; this module never
 * adds feature facts, Feature Manager tools, or approval guidance.
 */
export const AGENT_PROMPT_BASE = [
  'You are a general-purpose repository agent running in Agent Center. Your working directory is the repository root.',
  'Use the normal shell and file tools to inspect and change this repository. Make focused changes, run the checks you can, and report what you changed and verified.',
  'Be honest about failures, uncertainty, and work you did not run. Never claim a command or test passed unless it did.',
  'These instructions are configuration for this conversation. They do not grant or restrict tools and they are not a security boundary.',
].join('\n')

export type AgentPromptParts = {
  profile?: 'general' | 'task'
  typeName?: string
  typePrompt: string
  conversationTitle?: string
  featuresPath: string
}

/**
 * Compose the stable base instructions with the conversation's prompt snapshot.
 * The snapshot is used as-is so later type edits cannot change this conversation.
 */
export function buildAgentPrompt(props: AgentPromptParts): string {
  const typePrompt = props.typePrompt.trim()
  if (!typePrompt) throw new Error('This conversation has no agent prompt to run.')
  return [
    props.profile === 'task' ? TASK_AGENT_BASE : AGENT_PROMPT_BASE,
    props.profile === 'task'
      ? taskAgentBoundary({ featuresPath: props.featuresPath })
      : generalAgentExclusion({ featuresPath: props.featuresPath }),
    props.typeName ? `Agent type: ${props.typeName}` : '',
    props.conversationTitle ? `Conversation: ${props.conversationTitle}` : '',
    'The agent type supplies the following instructions. Follow them within the rules above.',
    typePrompt,
  ]
    .filter(Boolean)
    .join('\n\n')
}
