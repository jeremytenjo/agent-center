import {
  type AgentType,
  agentTypeSchema,
  FEATURE_AGENT_TYPE_ID,
  FEATURE_AGENT_TYPE_PROMPT,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_PROMPT,
  CONTENT_AGENT_TYPE_ID,
  CONTENT_AGENT_TYPE_PROMPT,
  MANAGER_AGENT_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_PROMPT,
  CUSTOM_AGENT_CREATOR_TYPE_ID,
  CUSTOM_AGENT_CREATOR_TYPE_PROMPT,
  builtInAgentTypeModels,
  PERSONAL_ASSISTANT_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_PROMPT,
} from '../../../../schemas/agentType.schema'
import { defaultAgentModelSettings } from '../../../../modules/providers/core/agentModels/agentModels'
import { buildManagerAgentPrompt } from '../../managerAgentPrompt/managerAgentPrompt'
import {
  SCHEDULED_AGENT_TYPE_ID,
  SCHEDULED_AGENT_TYPE_PROMPT,
} from '../../../../modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType'

const builtInTimestamp = '2025-01-01T00:00:00.000Z'

export function builtInFeatureAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: FEATURE_AGENT_TYPE_ID,
    name: 'Feature Agent',
    description:
      'Builds one planned feature end to end: it claims the tasks, implements them, records evidence, and verifies the work so you can approve the merge.',
    systemPrompt: FEATURE_AGENT_TYPE_PROMPT,
    // Feature agents choose their own model and effort per agent. These values
    // only give the built-in type a truthful display default.
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'feature' as const,
    requiresFeature: true,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

/** Startable types do not require a feature. */
export function builtInTaskAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: 'task',
    name: 'Task',
    description:
      'Does one job you describe, such as a fix or a small change, without a feature plan or approvals. It runs the checks and reports what changed.',
    systemPrompt:
      'Do the one task the user gives you, run the checks that matter, and report what changed and what you verified.',
    defaultModelId: 'gpt-6.1-terra',
    defaultEffort: 'medium',
    builtIn: true,
    requiresFeature: false,
    instructionProfile: 'task',
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInSetupAssistantAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: SETUP_ASSISTANT_AGENT_TYPE_ID,
    name: 'Agent Center Assistant',
    description:
      'Helps with Agent Center itself: setting up a project, answering questions, troubleshooting, upgrading, and fixing or improving the app.',
    systemPrompt: SETUP_ASSISTANT_AGENT_TYPE_PROMPT,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInContentAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: CONTENT_AGENT_TYPE_ID,
    name: 'Content Agent',
    description:
      'Turns your development work into content. Every Content Studio post has its own Content Agent chat that drafts and edits the post with you.',
    systemPrompt: CONTENT_AGENT_TYPE_PROMPT,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInManagerAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: MANAGER_AGENT_TYPE_ID,
    name: 'Manager',
    description: 'Plan, delegate, coordinate, and review implementations.',
    systemPrompt: buildManagerAgentPrompt().prompt,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInDatabaseUpdateAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: DATABASE_UPDATE_AGENT_TYPE_ID,
    name: 'Database Update Agent',
    description:
      'Brings Agent Center up to a shared database that a newer build migrated: finds the migrations, gets them onto main, and updates Agent Center.',
    systemPrompt: DATABASE_UPDATE_AGENT_TYPE_PROMPT,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInCustomAgentCreatorType(): AgentType {
  return agentTypeSchema.parse({
    id: CUSTOM_AGENT_CREATOR_TYPE_ID,
    name: 'Custom Agent Creator',
    description:
      'Helps you design a custom agent type for this project: it asks what the agent should do, drafts its prompt and defaults, and saves the type once you approve.',
    systemPrompt: CUSTOM_AGENT_CREATOR_TYPE_PROMPT,
    defaultModelId: builtInAgentTypeModels[CUSTOM_AGENT_CREATOR_TYPE_ID].modelId,
    defaultEffort: builtInAgentTypeModels[CUSTOM_AGENT_CREATOR_TYPE_ID].effort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInPersonalAssistantType(): AgentType {
  return agentTypeSchema.parse({
    id: PERSONAL_ASSISTANT_TYPE_ID,
    name: 'Personal Assistant',
    description:
      'Your global assistant across all projects. Runs Jobs, answers questions from your projects and Gmail, and stays reachable from your phone.',
    systemPrompt: PERSONAL_ASSISTANT_TYPE_PROMPT,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

/** Asks how often to run and what to do, then runs in this project on that schedule. */
export function builtInScheduledAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: SCHEDULED_AGENT_TYPE_ID,
    name: 'Scheduled',
    description:
      'Runs in this project on a schedule: it asks how often to run and what to do, then Agent Center starts a run each time.',
    systemPrompt: SCHEDULED_AGENT_TYPE_PROMPT,
    defaultModelId: builtInAgentTypeModels[SCHEDULED_AGENT_TYPE_ID].modelId,
    defaultEffort: builtInAgentTypeModels[SCHEDULED_AGENT_TYPE_ID].effort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export const builtInAgentTypes = (): AgentType[] => [
  builtInFeatureAgentType(),
  builtInSetupAssistantAgentType(),
  builtInTaskAgentType(),
  builtInContentAgentType(),
  builtInManagerAgentType(),
  builtInDatabaseUpdateAgentType(),
  builtInCustomAgentCreatorType(),
  builtInPersonalAssistantType(),
  builtInScheduledAgentType(),
]
