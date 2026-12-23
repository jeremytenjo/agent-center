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
import { loadFeatureBundle } from '../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { readFeatureAgents } from '../../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { featureAgentById } from '../../../../../core/agents/featureAgents/featureAgents'
import { alive, groupAlive } from '../../utils/processAlive/processAlive'
import { randomUUID } from 'node:crypto'
import { createWorkspaceCoordinator } from '../../utils/workspaceCoordination/workspaceCoordination'
import { startHandoffRuntime } from '../../utils/startHandoffRuntime/startHandoffRuntime'
import { directoryFor } from '../../utils/supervisorSocket/supervisorSocket'
import { createHandoffRuntimePort } from '../../utils/handoffRuntimePort/handoffRuntimePort'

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
  const locks = new Map<string, Promise<void>>()
  const withAgentLock = async <T>(id: string, action: () => Promise<T>): Promise<T> => {
    const prior = locks.get(id) ?? Promise.resolve()
    let release!: () => void
    const next = new Promise<void>((resolve) => {
      release = resolve
    })
    locks.set(id, next)
    await prior
    try {
      return await action()
    } finally {
      release()
      if (locks.get(id) === next) locks.delete(id)
    }
  }
  const key = (featureId: string, agentId: string): string => `${featureId}/${agentId}`
  const readAgent = async (args: Record<string, unknown>) => {
    const featureId = String(args.featureId ?? '')
    const bundle = await loadFeatureBundle({ root: props.root, featureId })
    const agents = readFeatureAgents({ state: bundle.state })
    const run =
      typeof args.runId === 'string'
        ? (bundle.state.agentRuns ?? []).find((item) => item.id === args.runId)
        : undefined
    return featureAgentById({
      agents: agents.agents,
      agentId: typeof args.agentId === 'string' ? args.agentId : run?.agentId,
      activeAgentId: agents.activeAgentId,
    })
  }
  const resolveAgentId = async (args: Record<string, unknown>): Promise<string> =>
    (await readAgent(args)).id
  const reconcile = async (
    args: Record<string, unknown>,
  ): Promise<{ journal: Journal | null; uncertain: boolean }> => {
    const featureId = String(args.featureId ?? '')
    const agentId = await resolveAgentId(args)
    const journal = await readJournal({ root: props.root, featureId, agentId })
    if (
      !journal ||
      !['starting', 'running'].includes(journal.status) ||
      journal.ownerPid === process.pid
    )
      return { journal, uncertain: false }
    if (alive(journal.ownerPid) || groupAlive(journal.ownerPid))
      return { journal, uncertain: true }
    const interrupted = transition(journal, 'interrupted')
    await saveJournal({ root: props.root, journal: interrupted })
    return { journal: interrupted, uncertain: false }
  }
  const responses = (conversation: {
    history?: { turns?: { items?: { type?: string }[] }[] } | null
  }): { type?: string }[] =>
    (conversation.history?.turns ?? [])
      .flatMap((turn) => turn.items ?? [])
      .filter((item) => item.type === 'agentMessage' || item.type === 'errorMessage')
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
  const startConversationTurn = async (
    turn: Parameters<ConversationRunner['send']>[0],
  ): Promise<{ delivered: boolean }> => {
    const { conversationId } = turn
    const before = await conversations.inspect({ conversationId })
    const at = new Date().toISOString()
    let next: Journal = {
      version: 1,
      runId: randomUUID(),
      featureId: '@conversation',
      agentId: conversationId,
      ownerPid: process.pid,
      status: 'starting',
      startedAt: at,
      updatedAt: at,
      events: [{ type: 'starting', at }],
    }
    await saveJournal({ root: props.root, journal: next })
    try {
      const result = await conversations.send(turn)
      next = transition(next, 'running')
      genericActive.set(conversationId, {
        journal: next,
        baseline: before.conversation.messages.length,
      })
      await saveJournal({ root: props.root, journal: next })
      return result
    } catch (error) {
      // A refused send never started a run, so nothing was interrupted.
      await saveJournal({ root: props.root, journal: transition(next, 'failed') })
      throw error
    }
  }
  /** Another, still-living process may own this conversation's turn. */
  const ownershipUncertain = async (conversationId: string): Promise<boolean> => {
    const journal = await readJournal({
      root: props.root,
      featureId: '@conversation',
      agentId: conversationId,
    })
    return Boolean(
      journal &&
      ['starting', 'running'].includes(journal.status) &&
      journal.ownerPid !== process.pid &&
      (alive(journal.ownerPid) || groupAlive(journal.ownerPid)),
    )
  }
  const stopConversation = async (conversationId: string) => {
    const result = await conversations.stop({ conversationId })
    if (!result.stopped) return result
    const journal = await readJournal({
      root: props.root,
      featureId: '@conversation',
      agentId: conversationId,
    })
    if (journal)
      await saveJournal({ root: props.root, journal: transition(journal, 'interrupted') })
    genericActive.delete(conversationId)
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
  return {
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
  }
}

export type SupervisorState = ReturnType<typeof createSupervisorState>
