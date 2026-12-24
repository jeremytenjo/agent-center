import type { StartClient } from '../../../startClient/startClient'
import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { resolveAgentRuntimeRoot } from '../../../../../../core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import type { AgentModelConfig } from '../../../../../../schemas/agentModel.schema'
import type {
  FeatureAgent,
  FeatureAgentMessage,
} from '../../../../../../schemas/state.schema'
import {
  transcriptFromItems,
  emptyThreadError,
} from '../../../utils/agentTranscript/agentTranscript'
import type { createGetAgentClient } from '../getAgentClient/getAgentClient'

/** A feature agent's stored messages followed by its Codex thread's transcript. */
export function createReadAgentTranscript(
  context: AgentRunnerContext & { startClient: StartClient } & {
    getClient: ReturnType<typeof createGetAgentClient>['getClient']
  },
) {
  const { key, props, clients, stopClient, syntheticRun, connectionForModel, getClient } =
    context
  const readAgentTranscript = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
  }): Promise<FeatureAgentMessage[]> => {
    const persisted = args.agent.messages ?? []
    if (args.model.runtime !== 'codex' || !args.agent.threadId) return persisted
    const run = syntheticRun(args.agent)
    const chatKey = key(args.featureId, run.id)
    // Resume the thread in the checkout the agent actually edits, which is the
    // feature's checkout unless the workspace gave the agent its own worktree.
    const { root: runtimeRoot } = await resolveAgentRuntimeRoot({
      root: props.root,
      featureId: args.featureId,
      agent: args.agent,
    })
    const client = await getClient({
      featureId: args.featureId,
      run,
      connection: connectionForModel(args.model),
      cwd: runtimeRoot,
    })
    let stop = true
    try {
      if (client.busy) {
        stop = false
        throw new Error('This agent is still responding.')
      }
      const history = await client.call('thread/read', {
        threadId: args.agent.threadId,
        includeTurns: true,
      })
      const items = (history?.thread?.turns ?? []).flatMap((turn: any) =>
        Array.isArray(turn?.items) ? turn.items : [],
      )
      return [...persisted, ...transcriptFromItems(items)]
    } catch (error) {
      if (emptyThreadError(error instanceof Error ? error.message : '')) return persisted
      throw error
    } finally {
      if (stop) {
        clients.delete(chatKey)
        await stopClient(client)
      }
    }
  }
  return { readAgentTranscript }
}
