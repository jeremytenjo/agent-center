import type { StartClient } from '../../../startClient/startClient'
import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { toPublicPendingQuestion } from '../../../../codexAppServer/userInputRequest/userInputRequest'
import { normalizeCodexHistory } from '../../../../providerEvents/providerEvents'
import { updateRun } from '../../../../../../core/agents/agentRuns/agentRuns'
import { type AgentModelConnection } from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../../../../schemas/agentModel.schema'
import type { AgentRun } from '../../../../../../schemas/state.schema'
import type { createGetAgentClient } from '../getAgentClient/getAgentClient'

/** A run's history and live state, interrupting a run whose server is gone. */
export function createInspectRun(
  context: AgentRunnerContext & { startClient: StartClient } & {
    getClient: ReturnType<typeof createGetAgentClient>['getClient']
  },
) {
  const { key, props, clients, ownerAlive, getClient } = context
  const inspectRun = async (args: {
    featureId: string
    run: AgentRun
    model: AgentModelConfig
    connection: AgentModelConnection
  }) => {
    let run = args.run
    if (
      ['starting', 'running'].includes(run.status) &&
      !ownerAlive(run) &&
      !clients.has(key(args.featureId, run.id))
    ) {
      run = (
        await updateRun({
          root: props.root,
          featureId: args.featureId,
          runId: run.id,
          expectedStatuses: ['starting', 'running'],
          patch: {
            status: 'interrupted',
            finishedAt: new Date().toISOString(),
            error: 'Agent Center restarted while this run was active.',
          },
        })
      ).run
    }
    if (!run.threadId)
      return {
        run,
        history: null,
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: 'No conversation was created.',
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    try {
      const client = await getClient({
        featureId: args.featureId,
        run,
        connection: args.connection,
      })
      const history = await client.call('thread/read', {
        threadId: run.threadId,
        includeTurns: true,
      })
      return {
        run,
        history: normalizeCodexHistory({ history: history.thread }).history,
        progress: client.progress,
        busy: client.busy,
        approval: client.approvals[0] ?? null,
        question: toPublicPendingQuestion({ question: client.pendingQuestion }).question,
        historyError: null,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    } catch (error) {
      return {
        run,
        history: null,
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: error instanceof Error ? error.message : 'History unavailable.',
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    }
  }
  return { inspectRun }
}
