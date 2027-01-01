import type { SupervisorState } from '../../../supervisorState/supervisorState'
import type { Runner } from '../../../../supervisorProtocol/supervisorProtocol'
import { saveJournal, transition } from '../../../../runtimeJournal/runtimeJournal'

/**
 * Stops a feature agent's turn and records its run as stopped. The agent's
 * message queue pauses, so the next queued message waits for the person.
 */
export async function stopSupervisedAgent(props: {
  state: SupervisorState
  args: Record<string, unknown>
}): Promise<unknown> {
  const { state, args } = props
  const { runner, active, withAgentLock, key, resolveAgentId, messageQueue } = state
  const featureId = String(args.featureId ?? '')
  const agentId = await resolveAgentId(args)
  const id = key(featureId, agentId)
  return withAgentLock(id, async () => {
    const entry = active.get(id)
    const current = entry ? await runner.inspectFeature({ featureId, agentId }) : null
    const result =
      entry && !current?.busy
        ? { stopped: true }
        : await runner.stopAgent(args as Parameters<Runner['stopAgent']>[0])
    if (entry) {
      await saveJournal({
        root: state.props.root,
        journal: transition(entry.journal, 'stopped'),
      })
      active.delete(id)
    }
    await messageQueue.pause({ kind: 'featureAgent', featureId, agentId }, 'Stopped')
    return result
  })
}
