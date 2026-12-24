import { featureAgentById } from '../../../../../../core/agents/featureAgents/featureAgents'
import {
  handoffFeatureAgentModel,
  setFeatureAgentEffort,
  setFeatureAgentModel,
} from '../../../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import {
  featureAgentStarted,
  readFeatureAgents,
} from '../../../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { resolveAgentModelConfig } from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import { loadFeatureBundle } from '../../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { type ResolvedAgent } from '../../../agentRunnerTypes'

/**
 * Loads a feature agent with a model that can run here, moving it to the
 * connected default model and a supported effort when its saved ones cannot.
 */
export async function resolveFeatureAgent(args: {
  root: string
  featureId: string
  agentId?: string
}): Promise<ResolvedAgent> {
  const bundle = await loadFeatureBundle({
    root: args.root,
    featureId: args.featureId,
  })
  const agentsState = readFeatureAgents({ state: bundle.state })
  let agent = featureAgentById({
    agents: agentsState.agents,
    agentId: args.agentId,
    activeAgentId: agentsState.activeAgentId,
  })
  const model = await resolveAgentModelConfig({ root: args.root, id: agent.modelId })
  if (model.id !== agent.modelId) {
    // The saved model cannot run here, so the agent moves to the connected
    // default. Its old provider session cannot resume; keep the saved transcript.
    const started = featureAgentStarted({ agent })
    if (started)
      await handoffFeatureAgentModel({
        root: args.root,
        featureId: args.featureId,
        agentId: agent.id,
        modelId: model.id,
        messages: agent.messages ?? [],
      })
    else
      await setFeatureAgentModel({
        root: args.root,
        featureId: args.featureId,
        agentId: agent.id,
        modelId: model.id,
      })
    agent = {
      ...agent,
      modelId: model.id,
      ...(started ? { threadId: undefined, dshSessionId: undefined } : {}),
    }
  }
  const efforts = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (agent.reasoningEffort && !efforts.includes(agent.reasoningEffort)) {
    const effort =
      model.defaultEffort && efforts.includes(model.defaultEffort)
        ? model.defaultEffort
        : efforts[0]
    await setFeatureAgentEffort({
      root: args.root,
      featureId: args.featureId,
      agentId: agent.id,
      effort,
    }).catch(() => undefined)
    agent = { ...agent, reasoningEffort: effort }
  }
  return {
    agent,
    model,
    agents: agentsState.agents,
    activeAgentId: agentsState.activeAgentId,
  }
}
