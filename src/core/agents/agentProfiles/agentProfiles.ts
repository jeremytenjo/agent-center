import {
  FEATURE_AGENT_TYPE_ID,
  type AgentType,
} from '../../../schemas/agentType.schema'

export type AgentInstructionProfile = 'feature' | 'general' | 'task'

/**
 * Only the built-in Feature Agent runs the feature instructions. Any other
 * type, built-in or custom, never resolves the feature profile, even if its
 * record says otherwise, so the two kinds stay separate by construction.
 */
export function resolveAgentInstructionProfile(props: {
  type: Pick<AgentType, 'id' | 'builtIn' | 'requiresFeature' | 'instructionProfile'>
}): AgentInstructionProfile {
  if (props.type.id === FEATURE_AGENT_TYPE_ID) return 'feature'
  if (
    props.type.builtIn &&
    !props.type.requiresFeature &&
    props.type.instructionProfile === 'task'
  )
    return 'task'
  return 'general'
}

/**
 * The read-only exclusion every general agent conversation starts with. Feature
 * workflows do not apply here, and the runner refuses feature writes.
 */
export function generalAgentExclusion(props: { featuresPath: string }): string {
  return [
    'You are not a Agent Center agent. Do not plan, implement, verify, or archive a feature.',
    'Do not use the feature-agent, feature-planner, feature-implementation, feature-review, or feature-archive skills.',
    `Do not create, edit, or delete anything under ${props.featuresPath}/**. That directory belongs to Agent Center.`,
  ].join('\n')
}

/** Task profile instructions: finish one scoped thing and report it. */
export const TASK_AGENT_BASE = [
  'You are a task agent in Agent Center. The user gives you one scoped task and you finish it at the repository root.',
  'Read what you need, make the smallest correct change, and run the checks that cover it. Do not widen the task.',
  'Report what you changed, what you ran, and anything you could not verify. Never claim a check passed unless it did.',
].join('\n')

export function taskAgentBoundary(props: { featuresPath: string }): string {
  return [
    'You are not a Agent Center agent: no plans, no approvals, no rubrics, and no feature lifecycle.',
    `Do not create, edit, or delete anything under ${props.featuresPath}/**. That directory belongs to Agent Center.`,
  ].join('\n')
}
