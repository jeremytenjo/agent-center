import { type ConversationRunner } from '../../../../supervisorProtocol/supervisorProtocol'
import {
  type Journal,
  readJournal,
  transition,
  saveJournal,
} from '../../../../runtimeJournal/runtimeJournal'
import { loadFeatureBundle } from '../../../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { readFeatureAgents } from '../../../../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { featureAgentById } from '../../../../../../../core/agents/featureAgents/featureAgents'
import { alive, groupAlive } from '../../../../utils/processAlive/processAlive'
import { randomUUID } from 'node:crypto'

/** The feature agent a supervisor method names by agent id or run id. */
export async function readSupervisedAgent(props: {
  root: string
  args: Record<string, unknown>
}) {
  const { args } = props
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

/**
 * An agent's run journal, marking a run interrupted when the process that
 * owned it is gone. Uncertain while another living process may own it.
 */
export async function reconcileAgentJournal(props: {
  root: string
  args: Record<string, unknown>
}): Promise<{ journal: Journal | null; uncertain: boolean }> {
  const { args } = props
  const featureId = String(args.featureId ?? '')
  const agentId = (await readSupervisedAgent(props)).id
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

/** The agent replies and errors in a conversation's history. */
export function agentResponses(conversation: {
  history?: { turns?: { items?: { type?: string }[] }[] } | null
}): { type?: string }[] {
  return (conversation.history?.turns ?? [])
    .flatMap((turn) => turn.items ?? [])
    .filter((item) => item.type === 'agentMessage' || item.type === 'errorMessage')
}

/** Starts a conversation turn with the run journal; the caller holds the conversation's lock. */
export async function startJournaledTurn(props: {
  root: string
  conversations: Pick<ConversationRunner, 'inspect' | 'send'>
  genericActive: Map<string, { journal: Journal; baseline: number }>
  turn: Parameters<ConversationRunner['send']>[0]
}): Promise<{ delivered: boolean }> {
  const { turn, conversations, genericActive } = props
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
export async function conversationOwnershipUncertain(props: {
  root: string
  conversationId: string
}): Promise<boolean> {
  const { conversationId } = props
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
