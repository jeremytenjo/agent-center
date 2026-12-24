import type { StartClient } from '../../../startClient/startClient'
import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { codexSandboxMode } from '../../../../../../core/agents/codexSandboxMode/codexSandboxMode'
import { readFeatureAgents } from '../../../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { type AgentModelConnection } from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import { loadFeatureBundle } from '../../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import type { AgentRun } from '../../../../../../schemas/state.schema'
import { type Client } from '../../../agentRunnerTypes'

/** Resumes a run's Codex thread in a client, reusing a live client with the same connection. */
export function createGetAgentClient(
  context: AgentRunnerContext & { startClient: StartClient },
) {
  const { key, props, clients, recovering, stopClient, ownerAlive, startClient } = context
  const getClient = async (args: {
    featureId: string
    run: AgentRun
    connection: AgentModelConnection
    allowRestart?: boolean
    cwd?: string
  }): Promise<Client> => {
    const clientKey = key(args.featureId, args.run.id)
    if (!args.run.threadId)
      throw new Error(
        'Conversation history is unavailable because no thread was created.',
      )
    const { state } = await loadFeatureBundle({
      root: props.root,
      featureId: args.featureId,
    })
    const { agents } = readFeatureAgents({ state })
    const runAgent = agents.find((candidate) => candidate.id === args.run.agentId)
    const active = (state.agentRuns ?? []).find(
      (candidate) =>
        candidate.id !== args.run.id &&
        candidate.threadId === args.run.threadId &&
        ['starting', 'running'].includes(candidate.status),
    )
    if (active)
      throw new Error(
        'This conversation is active in a newer run. Open that run to chat.',
      )
    const existing = clients.get(clientKey)
    if (existing) {
      if (existing.signature === args.connection.signature) return existing
      if (!args.allowRestart) return existing
      if (existing.busy)
        throw new Error(
          'The conversation is still responding with the previous model settings. Try again when it finishes.',
        )
      clients.delete(clientKey)
      recovering.delete(clientKey)
      await stopClient(existing)
    }
    if (
      ['starting', 'running'].includes(args.run.status) &&
      args.run.ownerPid !== process.pid &&
      ownerAlive(args.run)
    )
      throw new Error(
        'This run is active in another Agent Center server. Open its Agent Center to chat.',
      )
    let recovery = recovering.get(clientKey)
    if (!recovery) {
      recovery = (async () => {
        const client = await startClient({
          featureId: args.featureId,
          runId: args.run.id,
          connection: args.connection,
          ...(args.cwd ? { cwd: args.cwd } : {}),
        })
        try {
          await client.call('thread/resume', {
            threadId: args.run.threadId,
            cwd: args.cwd ?? props.root,
            approvalPolicy: 'never',
            ...codexSandboxMode({ readOnly: Boolean(runAgent?.worktreePrunedAt) }),
          })
          return client
        } catch (error) {
          clients.delete(clientKey)
          client.child.kill()
          throw error
        }
      })()
      recovering.set(clientKey, recovery)
    }
    try {
      return await recovery
    } finally {
      recovering.delete(clientKey)
    }
  }
  return { getClient }
}
