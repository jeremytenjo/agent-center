import type { SupervisorState } from '../supervisorState/supervisorState'
import type { Request, Runner } from '../../supervisorProtocol/supervisorProtocol'
import {
  handleConversationMethod,
  type ConversationMethodName,
} from '../../utils/handleConversationMethod/handleConversationMethod'
import { alive, groupAlive } from '../../utils/processAlive/processAlive'
import { conversationAttention } from '../../utils/conversationAttention/conversationAttention'
import { saveJournal, transition } from '../../runtimeJournal/runtimeJournal'
import { startFeatureTurn } from './utils/startFeatureTurn/startFeatureTurn'
import { inspectSupervisedFeature } from './utils/inspectSupervisedFeature/inspectSupervisedFeature'

/** Runs one supervisor method other than ping, stamp, bridge and restart. */
export async function dispatchSupervisorMethod(
  state: SupervisorState,
  message: {
    method: Exclude<Request['method'], 'ping' | 'stamp' | 'bridge' | 'restart'>
    args?: Request['args']
  },
): Promise<unknown> {
  const {
    props,
    runner,
    conversations,
    genericActive,
    active,
    withAgentLock,
    key,
    resolveAgentId,
    reconcile,
    stopConversation,
    workspace,
    handoffs,
  } = state
  const args = message.args ?? {}
  let value: unknown
  if (
    message.method === 'conversationInspect' ||
    message.method === 'conversationSend' ||
    message.method === 'conversationContinueQueued' ||
    message.method === 'conversationStop' ||
    message.method === 'conversationRename' ||
    message.method === 'conversationInbox' ||
    message.method === 'conversationDelete' ||
    message.method === 'conversationAnswerQuestion' ||
    message.method === 'conversationRespondApproval'
  ) {
    value = await handleConversationMethod({
      root: props.root,
      method: message.method as ConversationMethodName,
      args,
      conversations,
      genericActive,
      workspace,
      withAgentLock,
      isProcessAlive: (pid) => alive(pid) || groupAlive(pid),
      stopConversation,
      onConversationRetired: (retired) => handoffs.conversationRetired(retired),
    })
  } else if (message.method === 'conversationAttention') {
    value = await conversationAttention({
      conversations,
      activeConversationIds: Array.from(genericActive.keys()),
      features: runner,
      activeFeatureAgents: [...active.values()].map((entry) => entry.journal),
    })
  } else if (message.method === 'sendFeature' || message.method === 'launch') {
    value = await startFeatureTurn({ state, method: message.method, args })
  } else if (message.method === 'featureAgentBusy') {
    const agentId = await resolveAgentId(args)
    value = await withAgentLock(key(String(args.featureId ?? ''), agentId), async () => {
      const recovered = await reconcile({ ...args, agentId })
      return (
        recovered.uncertain ||
        runner.featureAgentBusy(args as Parameters<Runner['featureAgentBusy']>[0])
      )
    })
  } else if (message.method === 'reconcile') {
    const run = args.run as { id: string; agentId?: string; status: string }
    const runArgs = {
      featureId: args.featureId,
      agentId: run.agentId,
      runId: run.id,
    }
    const agentId = await resolveAgentId(runArgs)
    value = await withAgentLock(key(String(args.featureId ?? ''), agentId), async () => {
      const recovered = await reconcile({ ...runArgs, agentId })
      return recovered.uncertain
        ? run
        : runner.reconcile(args as Parameters<Runner['reconcile']>[0])
    })
  } else if (message.method === 'inspect' || message.method === 'send') {
    const agentId = await resolveAgentId(args)
    value = await withAgentLock(key(String(args.featureId ?? ''), agentId), async () => {
      const recovered = await reconcile({ ...args, agentId })
      if (recovered.uncertain)
        throw new Error(
          'An earlier agent process may still own this session. Wait for it to exit before continuing.',
        )
      const fn = runner[message.method as 'inspect' | 'send'] as (args: never) => unknown
      return fn(args as never)
    })
  } else if (message.method === 'stopAgent') {
    const agentId = await resolveAgentId(args)
    const id = key(String(args.featureId ?? ''), agentId)
    value = await withAgentLock(id, async () => {
      const entry = active.get(id)
      const current = entry
        ? await runner.inspectFeature({
            featureId: String(args.featureId ?? ''),
            agentId,
          })
        : null
      const result =
        entry && !current?.busy
          ? { stopped: true }
          : await runner.stopAgent(args as Parameters<Runner['stopAgent']>[0])
      if (entry) {
        await saveJournal({
          root: props.root,
          journal: transition(entry.journal, 'stopped'),
        })
        active.delete(id)
      }
      return result
    })
  } else if (message.method === 'inspectFeature') {
    value = await inspectSupervisedFeature({ state, args })
  } else {
    if (['setModel', 'deleteAgent', 'readAgentHistory'].includes(message.method)) {
      const agentId = await resolveAgentId(args)
      value = await withAgentLock(
        key(String(args.featureId ?? ''), agentId),
        async () => {
          const prior = await reconcile({ ...args, agentId })
          if (prior.uncertain)
            throw new Error(
              'An earlier agent process may still own this session. Wait for it to exit before continuing.',
            )
          const fn = runner[
            message.method as 'setModel' | 'deleteAgent' | 'readAgentHistory'
          ] as (args: never) => unknown
          return fn(args as never)
        },
      )
    } else {
      const fn = runner[message.method] as (args: never) => unknown
      value = await fn(args as never)
    }
  }
  return value
}
