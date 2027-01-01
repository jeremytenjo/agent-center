import type { SupervisorState } from '../supervisorState/supervisorState'
import type { Request, Runner } from '../../supervisorProtocol/supervisorProtocol'
import {
  handleConversationMethod,
  type ConversationMethodName,
} from '../../utils/handleConversationMethod/handleConversationMethod'
import { alive, groupAlive } from '../../utils/processAlive/processAlive'
import { conversationAttention } from '../../utils/conversationAttention/conversationAttention'
import {
  sendFeatureOrQueue,
  startFeatureTurn,
} from './utils/startFeatureTurn/startFeatureTurn'
import { inspectSupervisedFeature } from './utils/inspectSupervisedFeature/inspectSupervisedFeature'
import { stopSupervisedAgent } from './utils/stopSupervisedAgent/stopSupervisedAgent'
import { messageQueueRequestSchema } from '../../utils/messageQueueCoordination/messageQueueRequest'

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
    messageQueue,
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
      onConversationRetired: async (retired) => {
        await messageQueue.removeTarget({
          kind: 'conversation',
          conversationId: retired.conversationId,
        })
        await handoffs.conversationRetired(retired)
      },
      messageQueue,
    })
  } else if (message.method === 'messageQueue') {
    const request = messageQueueRequestSchema.parse(args)
    value = await messageQueue.handle(request.target, request.request)
  } else if (message.method === 'conversationAttention') {
    value = await conversationAttention({
      conversations,
      activeConversationIds: Array.from(genericActive.keys()),
      features: runner,
      activeFeatureAgents: [...active.values()].map((entry) => entry.journal),
    })
  } else if (message.method === 'sendFeature' && args.queueIfBusy === true) {
    value = await sendFeatureOrQueue({ state, args })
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
    value = await stopSupervisedAgent({ state, args })
  } else if (message.method === 'inspectFeature') {
    const inspected = await inspectSupervisedFeature({ state, args })
    // A chat agent has a message queue; a task run does not.
    value =
      typeof args.agentId === 'string'
        ? {
            ...(inspected as object),
            messageQueue: await messageQueue.view({
              kind: 'featureAgent',
              featureId: String(args.featureId ?? ''),
              agentId: args.agentId,
            }),
          }
        : inspected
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
          const result = await fn(args as never)
          if (message.method === 'deleteAgent')
            await messageQueue.removeTarget({
              kind: 'featureAgent',
              featureId: String(args.featureId ?? ''),
              agentId,
            })
          return result
        },
      )
    } else {
      const fn = runner[message.method] as (args: never) => unknown
      value = await fn(args as never)
    }
  }
  return value
}
