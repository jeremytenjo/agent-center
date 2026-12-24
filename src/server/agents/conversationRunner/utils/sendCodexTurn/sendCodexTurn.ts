import type { ResolvedConversation } from '../../conversationRunnerTypes'
import { updateAgentConversationRuntime } from '../../../../../core/agents/agentConversations/agentConversations'
import { type AgentModelConnection } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../../../schemas/agentModel.schema'
import type { RuntimeActivity } from '../../../runtimeActivity/runtimeActivity'
import { ensureAgentWorktree } from '../../../../../core/agents/agentWorktrees/agentWorktrees'
import { startCodexClient } from '../startCodexClient/startCodexClient'
import { readGitChanges, readGitRevision } from '../../../gitChanges/gitChanges'
import { startCodexTurn } from '../../../codexTurns/codexTurns'
import type { ConversationRunnerState } from '../../conversationRunnerState/conversationRunnerState'

/**
 * Sends a conversation's message to its Codex app server: restarts the server
 * when its MCP servers changed, starts or resumes the thread, and starts the turn.
 */
export async function sendCodexTurn(props: {
  state: Pick<
    ConversationRunnerState,
    | 'props'
    | 'codexClients'
    | 'enqueueSettle'
    | 'capabilitiesFor'
    | 'promptFor'
    | 'onTurnFailed'
  >
  activity: RuntimeActivity
  conversation: ResolvedConversation['conversation']
  model: AgentModelConfig
  message: string
  connection: AgentModelConnection
}): Promise<{ delivered: boolean }> {
  const args = props
  const { codexClients, enqueueSettle, capabilitiesFor, promptFor } = props.state
  const root = props.state.props.root
  const runtimeRoot =
    args.conversation.agentWorktree !== false
      ? (
          await ensureAgentWorktree({
            root: root,
            featureId: 'conversations',
            agentId: args.conversation.id,
          })
        ).path
      : root
  const capabilities = await capabilitiesFor(args.conversation)
  const capabilityKey = JSON.stringify(capabilities.servers)
  const previous = codexClients.get(args.conversation.id)
  // The app server keeps its MCP servers for its lifetime; restart it when they change.
  if (previous && !previous.busy && previous.capabilityKey !== capabilityKey) {
    codexClients.delete(args.conversation.id)
    previous.child.kill()
  }
  const existing = codexClients.get(args.conversation.id)
  const client =
    existing ??
    (await startCodexClient({
      root: root,
      conversationId: args.conversation.id,
      typeName: args.conversation.typeName,
      connection: args.connection,
      runtimeRoot,
      additionalServers: capabilities.servers,
      codexClients,
      enqueueSettle,
      onTurnFailed: props.state.onTurnFailed,
    }))
  client.capabilityKey = capabilityKey
  try {
    if (args.conversation.threadId) {
      await client.call('thread/resume', {
        threadId: args.conversation.threadId,
        cwd: runtimeRoot,
        approvalPolicy: 'never',
      })
      client.threadId = args.conversation.threadId
    } else {
      const result = await client.call('thread/start', {
        cwd: runtimeRoot,
        model: args.model.model,
        approvalPolicy: 'never',
        developerInstructions: await promptFor(args.conversation, capabilities),
      })
      const threadId = result?.thread?.id
      if (typeof threadId !== 'string' || !threadId)
        throw new Error('Codex did not return a thread ID.')
      await enqueueSettle(() =>
        updateAgentConversationRuntime({
          root: root,
          id: args.conversation.id,
          patch: { threadId },
        }),
      )
      client.threadId = threadId
    }
    client.activity = args.activity
    args.activity.setNativeSession({
      id: client.threadId!,
      resumed: Boolean(args.conversation.threadId),
    })
    client.runtimeRoot = runtimeRoot
    client.baseline = await readGitChanges({ root: runtimeRoot })
    client.startRevision = await readGitRevision({ root: runtimeRoot })
    client.busy = true
    client.progress = ''
    client.activities = []
    client.stopped = false
    await startCodexTurn({
      client,
      params: {
        threadId: client.threadId,
        model: args.model.model,
        effort: args.conversation.effort,
        input: [
          {
            type: 'text',
            // A resumed thread keeps the instructions it started with, so current
            // handoff guidance rides along with each message instead.
            text:
              args.conversation.threadId && capabilities.guidance
                ? `${capabilities.guidance}\n\n${args.message}`
                : args.message,
            text_elements: [],
          },
        ],
      },
    })
    return { delivered: true }
  } catch (error) {
    client.busy = false
    throw error
  }
}
