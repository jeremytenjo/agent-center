import { transition, saveJournal } from '../../../runtimeJournal/runtimeJournal'
import type { SupervisorState } from '../../supervisorState/supervisorState'

/**
 * Closes a conversation run's journal once its turn has ended: completed with
 * an agent reply, failed with an error, otherwise interrupted. Then starts
 * held turns and handoffs that may now run.
 */
export async function settleConversationRun(props: {
  state: SupervisorState
  conversationId: string
  entry: SupervisorState['genericActive'] extends Map<string, infer Entry> ? Entry : never
}): Promise<void> {
  const { state, conversationId: id, entry } = props
  const { conversations, genericActive, workspace, handoffs } = state
  if (genericActive.get(id) !== entry) return
  const inspected = await conversations.inspect({ conversationId: id })
  if (inspected.busy || genericActive.get(id) !== entry) return
  const result = inspected.conversation.messages
    .slice(entry.baseline)
    .filter((item) => item.role === 'agent' || item.role === 'error')
    .at(-1)
  await saveJournal({
    root: state.props.root,
    journal: transition(
      entry.journal,
      result?.role === 'agent'
        ? 'completed'
        : result?.role === 'error'
          ? 'failed'
          : 'interrupted',
    ),
  })
  genericActive.delete(id)
  void workspace.drainQueue()
  void state.messageQueue.drain()
  void handoffs.kick()
}
