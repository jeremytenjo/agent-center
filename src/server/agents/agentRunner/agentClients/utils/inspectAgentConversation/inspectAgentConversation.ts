import type { StartClient } from '../../../startClient/startClient'
import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { toPublicPendingQuestion } from '../../../../codexAppServer/userInputRequest/userInputRequest'
import { normalizeCodexHistory } from '../../../../providerEvents/providerEvents'
import { type AgentModelConnection } from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../../../../schemas/agentModel.schema'
import type { FeatureAgent } from '../../../../../../schemas/state.schema'
import {
  emptyThreadError,
  withAgentMessages,
} from '../../../utils/agentTranscript/agentTranscript'
import type { createEnsureAgentThread } from '../ensureAgentThread/ensureAgentThread'
import type { createGetAgentClient } from '../getAgentClient/getAgentClient'

/** A feature agent's conversation history and live state, creating its thread if needed. */
export function createInspectAgentConversation(
  context: AgentRunnerContext & { startClient: StartClient } & {
    getClient: ReturnType<typeof createGetAgentClient>['getClient']
    ensureAgentThread: ReturnType<typeof createEnsureAgentThread>['ensureAgentThread']
  },
) {
  const { agentRuntimeRoot, getClient, ensureAgentThread } = context
  const inspectAgentConversation = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
    connection: AgentModelConnection
  }) => {
    const runtime = await agentRuntimeRoot({
      featureId: args.featureId,
      agent: args.agent,
    })
    const agent = runtime.agent
    const run = await ensureAgentThread({ ...args, agent, runtimeRoot: runtime.root })
    try {
      const client = await getClient({
        featureId: args.featureId,
        run,
        connection: args.connection,
        cwd: runtime.root,
      })
      const history = await client.call('thread/read', {
        threadId: run.threadId,
        includeTurns: true,
      })
      return {
        run,
        history: withAgentMessages(
          normalizeCodexHistory({ history: history.thread }).history,
          args.agent.messages,
        ),
        progress: client.progress,
        busy: client.busy,
        approval: client.approvals[0] ?? null,
        question: toPublicPendingQuestion({ question: client.pendingQuestion }).question,
        historyError: null,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
        agent: { id: args.agent.id, name: args.agent.name },
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'History unavailable.'
      if (emptyThreadError(message))
        return {
          run,
          history: withAgentMessages({ turns: [] }, args.agent.messages),
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError: null,
          model: args.model.id,
          runtime: args.model.runtime,
          agent: { id: args.agent.id, name: args.agent.name },
        }
      return {
        run,
        history: withAgentMessages({ turns: [] }, args.agent.messages),
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: message,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
        agent: { id: args.agent.id, name: args.agent.name },
      }
    }
  }
  return { inspectAgentConversation }
}
