import type { DevelopmentSession } from '../../../../schemas/activity.schema'
import { appendFeatureAgentMessages } from '../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { setFeatureAgentDshSession } from '../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import {
  createAgentModelConnection,
  type AgentModelConnection,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { createClaudeProcessPool } from '../../claudeProcessPool/createClaudeProcessPool'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveAgentRuntimeRoot } from '../../../../core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import type { AgentRun, FeatureAgent } from '../../../../schemas/state.schema'
import {
  type Client,
  type DshJob,
  type TranscriptRole,
  type PendingAttachment,
} from '../agentRunnerTypes'
import { agentRunId } from '../utils/agentRunIds/agentRunIds'
import { resolveFeatureAgent } from './utils/resolveFeatureAgent/resolveFeatureAgent'
import {
  readDshQuestion,
  stopClient,
  writeDshModelPatch as writeModelPatch,
  writeMessageAttachments,
} from './utils/agentRunnerFiles/agentRunnerFiles'

export function createAgentRunnerContext(props: {
  root: string
  command?: string
  dshCommand?: string
}) {
  const ownerAlive = (run: AgentRun): boolean => {
    if (!run.ownerPid) return false
    try {
      process.kill(run.ownerPid, 0)
      return true
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EPERM'
    }
  }
  const clients = new Map<string, Client>()
  const recovering = new Map<string, Promise<Client>>()
  const agentThreads = new Map<string, Promise<AgentRun>>()
  const dshJobs = new Map<string, DshJob>()
  // One warm Claude Code process per feature agent, reused across turns.
  const { pool: claudePool } = createClaudeProcessPool()
  // The briefing each agent's session last received, so a turn sends it again only when it changed.
  const sentBriefings = new Map<string, string>()
  const connectionForModel = (model: AgentModelConfig): AgentModelConnection =>
    createAgentModelConnection({
      model,
      commandOverride: props.command,
      dshCommandOverride: props.dshCommand,
    })
  const key = (featureId: string, runId: string): string => `${featureId}/${runId}`
  const dshKey = (featureId: string, agentId: string): string => `${featureId}/${agentId}`
  const resolveAgent = (args: { featureId: string; agentId?: string }) =>
    resolveFeatureAgent({ root: props.root, ...args })
  const appendMessages = async (args: {
    featureId: string
    agentId: string
    activitySession?: DevelopmentSession
    messages: { role: TranscriptRole; text: string }[]
  }): Promise<void> => {
    await appendFeatureAgentMessages({
      root: props.root,
      featureId: args.featureId,
      agentId: args.agentId,
      messages: args.messages,
      activitySession: args.activitySession,
    })
  }
  const saveDshSession = async (args: {
    featureId: string
    agentId: string
    sessionId: string
  }): Promise<void> => {
    await setFeatureAgentDshSession({
      root: props.root,
      featureId: args.featureId,
      agentId: args.agentId,
      sessionId: args.sessionId,
    })
  }
  const writeAttachments = (args: {
    featureId: string
    attachments?: PendingAttachment[]
  }) => writeMessageAttachments({ root: props.root, ...args })
  const writeDshModelPatch = (
    model: AgentModelConfig,
    effort: string | undefined,
    browserAgentId: string,
  ) => writeModelPatch({ root: props.root, model, effort, browserAgentId })
  const getRun = async (featureId: string, runId: string): Promise<AgentRun> => {
    const { state } = await loadFeatureBundle({ root: props.root, featureId })
    const run = (state.agentRuns ?? []).find((item) => item.id === runId)
    if (!run) throw new Error('Agent run not found.')
    return run
  }
  const activeRunForAgent = async (args: {
    featureId: string
    agent: FeatureAgent
  }): Promise<AgentRun | undefined> => {
    if (!args.agent.threadId) return undefined
    const { state } = await loadFeatureBundle({
      root: props.root,
      featureId: args.featureId,
    })
    return (state.agentRuns ?? []).find(
      (run) =>
        run.threadId === args.agent.threadId &&
        ['starting', 'running'].includes(run.status),
    )
  }
  const syntheticRun = (agent: FeatureAgent): AgentRun => ({
    id: agentRunId(agent.id),
    taskId: '',
    planVersion: '',
    status: 'completed',
    startedAt: agent.createdAt,
    threadId: agent.threadId,
    agentId: agent.id,
  })
  const agentRuntimeRoot = async (args: {
    featureId: string
    agent: FeatureAgent
  }): Promise<{ root: string; agent: FeatureAgent }> =>
    resolveAgentRuntimeRoot({
      root: props.root,
      featureId: args.featureId,
      agent: args.agent,
    })
  return {
    props,
    ownerAlive,
    clients,
    recovering,
    agentThreads,
    dshJobs,
    claudePool,
    sentBriefings,
    connectionForModel,
    key,
    dshKey,
    resolveAgent,
    appendMessages,
    saveDshSession,
    writeAttachments,
    writeDshModelPatch,
    readDshQuestion,
    stopClient,
    getRun,
    activeRunForAgent,
    syntheticRun,
    agentRuntimeRoot,
  }
}

export type AgentRunnerContext = ReturnType<typeof createAgentRunnerContext>
