import type { StartClient } from '../../../startClient/startClient'
import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { codexSandboxMode } from '../../../../../../core/agents/codexSandboxMode/codexSandboxMode'
import { setFeatureAgentThread } from '../../../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { readFeatureAgents } from '../../../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { type AgentModelConnection } from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import { loadFeatureBundle } from '../../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import type { AgentModelConfig } from '../../../../../../schemas/agentModel.schema'
import type { AgentRun, FeatureAgent } from '../../../../../../schemas/state.schema'
import { handoffText } from '../../../utils/agentTranscript/agentTranscript'
import { agentSystemInstructions } from '../../../utils/agentSystemInstructions/agentSystemInstructions'
import { agentRunId } from '../../../utils/agentRunIds/agentRunIds'

/** Creates a feature agent's Codex thread once, handing off any earlier transcript. */
export function createEnsureAgentThread(
  context: AgentRunnerContext & { startClient: StartClient },
) {
  const { key, props, clients, startClient, syntheticRun, agentThreads } = context
  const ensureAgentThread = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
    connection: AgentModelConnection
    runtimeRoot?: string
  }): Promise<AgentRun> => {
    if (args.agent.threadId) return syntheticRun(args.agent)
    const creationKey = key(args.featureId, agentRunId(args.agent.id))
    const pending = agentThreads.get(creationKey)
    if (pending) return pending
    const creation = (async (): Promise<AgentRun> => {
      const bundle = await loadFeatureBundle({
        root: props.root,
        featureId: args.featureId,
      })
      const latest = readFeatureAgents({ state: bundle.state })
      const current = latest.agents.find((candidate) => candidate.id === args.agent.id)
      if (current?.threadId) return syntheticRun(current)
      const client = await startClient({
        featureId: args.featureId,
        runId: agentRunId(args.agent.id),
        connection: args.connection,
        ...(args.runtimeRoot ? { cwd: args.runtimeRoot } : {}),
      })
      try {
        const handoff = args.agent.messages?.length
          ? `Conversation so far, handed off from an earlier model. Continue it using this transcript:\n\n${handoffText(args.agent.messages)}`
          : ''
        const developerInstructions = agentSystemInstructions({
          featureId: args.featureId,
          agentName: args.agent.name,
          agentGoal: args.agent.goal,
          feature: bundle.feature,
          featuresPath: (await resolveFeaturesRoot({ root: props.root })).featuresPath,
          handoff,
        })
        const result = await client.call('thread/start', {
          cwd: args.runtimeRoot ?? props.root,
          model: args.model.model,
          approvalPolicy: 'never',
          ...codexSandboxMode({ readOnly: Boolean(current?.worktreePrunedAt) }),
          developerInstructions,
        })
        const threadId = result?.thread?.id
        if (typeof threadId !== 'string' || !threadId)
          throw new Error('Codex did not return a thread ID.')
        await setFeatureAgentThread({
          root: props.root,
          featureId: args.featureId,
          agentId: args.agent.id,
          threadId,
        })
        return { ...syntheticRun({ ...args.agent, threadId }), threadId }
      } catch (error) {
        clients.delete(creationKey)
        client.child.kill()
        throw error
      }
    })()
    agentThreads.set(creationKey, creation)
    try {
      return await creation
    } finally {
      agentThreads.delete(creationKey)
    }
  }
  return { ensureAgentThread }
}
