import { join } from 'node:path'

import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { isManagerConversation } from '../../../../../modules/handoffs/core/handoffConversations/handoffConversations'
import {
  listRuns,
  openHandoffStore,
} from '../../../../../modules/handoffs/core/handoffWork/handoffWork'
import { publishHandoffChanges } from '../../../../../modules/handoffs/core/handoffChanges/handoffChanges'
import {
  settleRemovedConversation,
  suspendManagerInitiatives,
} from '../../../../../modules/handoffs/core/conversationRemoval/conversationRemoval'
import {
  clearHandoffCredentials,
  configureHandoffCredentials,
  revokeHandoffCredentials,
} from '../../../../../modules/handoffs/server/handoffCredentials/handoffCredentials'
import { createHandoffCoordinator } from '../../../../../modules/handoffs/server/handoffCoordinator/handoffCoordinator'
import type { HandoffRuntimePort } from '../../../../../modules/handoffs/server/handoffCoordinator/utils/handoffRuntimePort'
import { createHandoffToolServer } from '../../../../../modules/handoffs/server/handoffToolServer/handoffToolServer'

/**
 * Turns on handoffs inside the runtime supervisor, the process that owns
 * every conversation turn: per-conversation tool credentials, the local
 * socket the handoff MCP servers call, and the coordinator that dispatches,
 * settles, and routes handoff work. It runs whether or not any window is open.
 */
export function startHandoffRuntime(props: {
  root: string
  /** The supervisor's private directory. */
  directory: string
  runtime: HandoffRuntimePort
}) {
  const socketPath = join(props.directory, 'h.sock')
  configureHandoffCredentials({
    directory: join(props.directory, 'handoff-credentials'),
    socketPath,
  })
  const coordinator = createHandoffCoordinator({
    root: props.root,
    runtime: props.runtime,
    // Changes made here reach the server's live events through this signal.
    onCycle: () => publishHandoffChanges({ root: props.root }),
    onError: (error) =>
      process.stderr.write(
        `Handoff coordinator: ${error instanceof Error ? error.message : String(error)}\n`,
      ),
  })
  const tools = createHandoffToolServer({
    root: props.root,
    socketPath,
    onChange: () => void coordinator.kick(),
  })
  tools.listening.catch((error) =>
    process.stderr.write(`Handoff tools unavailable: ${String(error)}\n`),
  )
  void coordinator.kick()

  return {
    kick: () => coordinator.kick(),
    /**
     * Called under the conversation's lock when it is archived or before it is
     * deleted. A Manager stops coordinating: its executable initiatives pause
     * and its tools stop working. A deleted destination gives back its
     * reservations. An archived destination keeps a running run's tools so it
     * can still report; it just receives no new work.
     */
    conversationRetired: async (args: {
      conversationId: string
      reason: 'archived' | 'deleted'
    }): Promise<void> => {
      const conversation = await getAgentConversation({
        root: props.root,
        id: args.conversationId,
      }).catch(() => null)
      if (conversation && isManagerConversation({ conversation }).manager) {
        await suspendManagerInitiatives({
          root: props.root,
          managerConversationId: args.conversationId,
          reason: `The Manager conversation was ${args.reason}.`,
        })
        revokeHandoffCredentials({
          root: props.root,
          conversationId: args.conversationId,
        })
      }
      if (args.reason === 'deleted') {
        await settleRemovedConversation({
          root: props.root,
          conversationId: args.conversationId,
          reason: 'The implementation conversation was deleted.',
        })
        revokeHandoffCredentials({
          root: props.root,
          conversationId: args.conversationId,
        })
      } else {
        const { store } = await openHandoffStore({ root: props.root })
        const active = listRuns({ store, status: 'running' }).runs.some(
          (run) => run.destinationConversationId === args.conversationId,
        )
        if (!active)
          revokeHandoffCredentials({
            root: props.root,
            conversationId: args.conversationId,
          })
      }
      void coordinator.kick()
    },
    close: async (): Promise<void> => {
      coordinator.close()
      await tools.close().catch(() => undefined)
      clearHandoffCredentials()
    },
  }
}
