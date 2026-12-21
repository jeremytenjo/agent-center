import { resolveAgentCapabilities } from '../../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

type FeatureContext = {
  title: string
  description?: string
  discovery?: { desiredOutcome?: string }
}

export const featureGoalText = (feature: FeatureContext): string =>
  feature.discovery?.desiredOutcome?.trim() || feature.description?.trim() || ''

export const agentSystemInstructions = (props: {
  featureId: string
  agentName: string
  agentGoal?: string
  feature: FeatureContext
  featuresPath: string
  handoff?: string
}): string =>
  [
    `You are the dedicated agent "${props.agentName}" handling feature "${props.feature.title}" (${props.featureId}).`,
    featureGoalText(props.feature)
      ? `Feature goal: ${featureGoalText(props.feature)}`
      : '',
    props.agentGoal?.trim() ? `Your assigned goal: ${props.agentGoal.trim()}` : '',
    'Work only on this feature. Use Agent Center to inspect its requirements, tasks, and state before feature-specific guidance or implementation. Follow the repository instructions and approval gates.',
    'Load the feature-agent skill at ' +
      (process.env.AGENT_CENTER_HOME ?? '.') +
      `/.agents/skills/feature-agent/SKILL.md and follow it. Run Agent Center with "$AC_CLI" (never edit ${props.featuresPath}/** directly). Start from "$AC_CLI decision dossier <feature>". Propose decisions as drafts; never approve or accept them.`,
    'When you create or save an image, show it inline in your reply using markdown image syntax: ![short description](path-or-url).',
    ...resolveAgentCapabilities({}).capabilities.promptAddenda,
    props.handoff ?? '',
  ]
    .filter(Boolean)
    .join('\n')
