import {
  runtimeStamp,
  type ConversationRunner,
} from '../../supervisorProtocol/supervisorProtocol'
import { createAgentRunner } from '../../../agentRunner/agentRunner'
import { createConversationRunner } from '../../../conversationRunner/conversationRunner'
import { flushActivityQueue } from '../../../../../core/activity/activityQueue/activityQueue'
import {
  type Journal,
  readJournal,
  transition,
  saveJournal,
} from '../../runtimeJournal/runtimeJournal'
import { createWorkspaceCoordinator } from '../../utils/workspaceCoordination/workspaceCoordination'
import { startHandoffRuntime } from '../../utils/startHandoffRuntime/startHandoffRuntime'
import { directoryFor } from '../../utils/supervisorSocket/supervisorSocket'
import { createHandoffRuntimePort } from '../../utils/handoffRuntimePort/handoffRuntimePort'
import { createAgentLocks } from './utils/agentLocks/agentLocks'
import { createMessageQueueCoordinator } from '../../utils/messageQueueCoordination/messageQueueCoordination'
import {
  isQueueTargetIdle,
  sendQueuedMessage,
} from '../utils/queuedMessageTurn/queuedMessageTurn'
import {
  agentResponses,
  conversationOwnershipUncertain,
  reconcileAgentJournal,
  readSupervisedAgent,
  startJournaledTurn,
} from './utils/supervisorJournals/supervisorJournals'

export type SupervisorProps = { root: string; command?: string; dshCommand?: string }

/** The supervisor's runners, run bookkeeping and the helpers its methods share. */
export function createSupervisorState(props: SupervisorProps) {
  // Taken at startup: it describes the code and environment this process runs.
  const stamp = runtimeStamp(props).catch(() => '')
  const runner = createAgentRunner(props)
  const conversations = createConversationRunner(props)
  void flushActivityQueue({ root: props.root }).flushed
  const genericActive = new Map<string, { journal: Journal; baseline: number }>()
  const active = new Map<
    string,
    { journal: Journal; baselineResponses: number; settledAt?: number; error?: string }
  >()
  const starting = new Set<string>()
  const { locks, withAgentLock } = createAgentLocks()
  const key = (featureId: string, agentId: string): string => `${featureId}/${agentId}`
  const readAgent = (args: Record<string, unknown>) =>
    readSupervisedAgent({ root: props.root, args })
  const resolveAgentId = async (args: Record<string, unknown>): Promise<string> =>
    (await readAgent(args)).id
  const reconcile = (args: Record<string, unknown>) =>
    reconcileAgentJournal({ root: props.root, args })
  const responses = agentResponses
  const monitor = async (entry: {
    journal: Journal
    baselineResponses: number
    settledAt?: number
    error?: string
  }): Promise<void> => {
    const id = key(entry.journal.featureId, entry.journal.agentId)
    try {
      await withAgentLock(id, async () => {
        if (active.get(id) !== entry) return
        const conversation = await runner.inspectFeature({
          featureId: entry.journal.featureId,
          agentId: entry.journal.agentId,
        })
        entry.error = undefined
        if (conversation.busy) {
          entry.settledAt = undefined
          return
        }
        if (!active.has(id)) return
        const newResponses = responses(conversation).slice(entry.baselineResponses)
        if (newResponses.length > 0) {
          await saveJournal({
            root: props.root,
            journal: transition(
              entry.journal,
              newResponses.at(-1)?.type === 'errorMessage' ? 'failed' : 'completed',
            ),
          })
          active.delete(id)
          return
        }
        entry.settledAt ??= Date.now()
        if (Date.now() - entry.settledAt >= 5000) {
          await saveJournal({
            root: props.root,
            journal: transition(entry.journal, 'interrupted'),
          })
          active.delete(id)
        }
      })
    } catch {
      entry.error =
        'Agent output could not be finalized. Check the conversation or stop the run.'
    }
  }
  /** Starts a conversation turn with the run journal; the caller holds the conversation's lock. */
  const startConversationTurn = (turn: Parameters<ConversationRunner['send']>[0]) =>
    startJournaledTurn({ root: props.root, conversations, genericActive, turn })
  /** Another, still-living process may own this conversation's turn. */
  const ownershipUncertain = (conversationId: string) =>
    conversationOwnershipUncertain({ root: props.root, conversationId })
  const stopConversation = async (conversationId: string) => {
    const result = await conversations.stop({ conversationId })
    if (!result.stopped) return result
    const journal = await readJournal({
      root: props.root,
      featureId: '@conversation',
      agentId: conversationId,
    })
    // Forget the run before recording it, so a settle racing this stop sees
    // it is no longer active and does not record it as interrupted.
    genericActive.delete(conversationId)
    if (journal)
      await saveJournal({ root: props.root, journal: transition(journal, 'stopped') })
    return result
  }
  const workspace = createWorkspaceCoordinator({
    root: props.root,
    withLock: withAgentLock,
    activeConversationIds: () => Array.from(genericActive.keys()),
    isConversationBusy: (id) =>
      genericActive.has(id) || conversations.busy({ conversationId: id }),
    isOwnershipUncertain: ownershipUncertain,
    startTurn: (args) => startConversationTurn(args),
    onTurnQueued: (args) => conversations.nameFromHeldMessage(args),
  })
  const handoffs = startHandoffRuntime({
    root: props.root,
    directory: directoryFor(props.root),
    runtime: createHandoffRuntimePort({
      conversations,
      isActive: (id) => genericActive.has(id),
      ownershipUncertain,
      withLock: withAgentLock,
      startTurn: startConversationTurn,
      stopConversation,
      workspace,
    }),
  })
  // The queue calls back into the finished state to check and start turns.
  let built: SupervisorState | null = null
  const messageQueue = createMessageQueueCoordinator({
    root: props.root,
    withLock: withAgentLock,
    isIdle: (target) => (built ? isQueueTargetIdle(built, target) : false),
    send: (target, message) => {
      if (!built) throw new Error('The agent runtime is still starting.')
      return sendQueuedMessage(built, target, message)
    },
  })
  const state = {
    props,
    stamp,
    runner,
    conversations,
    genericActive,
    active,
    starting,
    locks,
    withAgentLock,
    key,
    readAgent,
    resolveAgentId,
    reconcile,
    responses,
    monitor,
    startConversationTurn,
    ownershipUncertain,
    stopConversation,
    workspace,
    handoffs,
    messageQueue,
  }
  built = state
  return state
}

export type SupervisorState = ReturnType<typeof createSupervisorState>
