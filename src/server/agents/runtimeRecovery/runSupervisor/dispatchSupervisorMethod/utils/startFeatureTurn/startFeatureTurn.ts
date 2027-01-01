import type { SupervisorState } from '../../../supervisorState/supervisorState'
import type { Runner } from '../../../../supervisorProtocol/supervisorProtocol'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../../../core/errors/AgentCenterError'
import {
  type Journal,
  saveJournal,
  transition,
} from '../../../../runtimeJournal/runtimeJournal'
import { randomUUID } from 'node:crypto'
import { queueIfBusy } from '../../../../utils/handleConversationMethod/handleConversationMethod'

/**
 * Sends a feature agent's message or launches a task run with a run journal,
 * refusing while the agent is starting, responding, or owned by an earlier process.
 */
export async function startFeatureTurn(props: {
  state: SupervisorState
  method: 'sendFeature' | 'launch'
  args: Record<string, unknown>
}): Promise<unknown> {
  const { state, args } = props
  const message = { method: props.method }
  const {
    props: supervisorProps,
    runner,
    active,
    starting,
    withAgentLock,
    key,
    resolveAgentId,
    reconcile,
    responses,
  } = state
  const agentId = await resolveAgentId(args)
  const featureId = String(args.featureId ?? '')
  const id = key(featureId, agentId)
  if (starting.has(id))
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: 'This agent is still starting a response.',
    })
  starting.add(id)
  try {
    return await withAgentLock(id, async () => {
      const previous = await reconcile({ ...args, agentId })
      if (previous.uncertain)
        throw new Error(
          'An earlier supervisor may still own this session. Wait for it to exit before retrying; the earlier request may have partially completed.',
        )
      if (active.has(id) || runner.featureAgentBusy({ featureId, agentId }))
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: 'This agent is still responding. Try again when it finishes.',
        })
      const at = new Date().toISOString()
      let journal: Journal = {
        version: 1,
        runId: randomUUID(),
        featureId,
        agentId,
        ownerPid: process.pid,
        status: 'starting',
        startedAt: at,
        updatedAt: at,
        events: [{ type: 'starting', at }],
      }
      await saveJournal({ root: supervisorProps.root, journal })
      try {
        const before = await runner.inspectFeature({ featureId, agentId })
        const baselineResponses = responses(before).length
        const result =
          message.method === 'launch'
            ? await runner.launch(args as Parameters<Runner['launch']>[0])
            : await runner.sendFeature(args as Parameters<Runner['sendFeature']>[0])
        if (message.method === 'launch')
          journal.runId = (result as { run: { id: string } }).run.id
        journal = transition(journal, 'running')
        active.set(id, { journal, baselineResponses })
        await saveJournal({ root: supervisorProps.root, journal })
        return result
      } catch (error) {
        await saveJournal({
          root: supervisorProps.root,
          journal: transition(journal, 'interrupted'),
        })
        throw error
      }
    })
  } finally {
    starting.delete(id)
  }
}

/**
 * Sends a person's message to a feature chat agent, or queues it behind
 * messages already waiting or while the agent is busy (`queueIfBusy`).
 */
export async function sendFeatureOrQueue(props: {
  state: SupervisorState
  args: Record<string, unknown>
}): Promise<unknown> {
  const { state, args } = props
  const message = queueIfBusy(args)
  const { queueIfBusy: _queue, ...sendArgs } = args
  if (!message) return startFeatureTurn({ state, method: 'sendFeature', args: sendArgs })
  const agentId =
    typeof args.agentId === 'string' ? args.agentId : await state.resolveAgentId(args)
  return state.messageQueue.sendOrQueue(
    { kind: 'featureAgent', featureId: String(args.featureId ?? ''), agentId },
    message,
    () => startFeatureTurn({ state, method: 'sendFeature', args: sendArgs }),
  )
}
