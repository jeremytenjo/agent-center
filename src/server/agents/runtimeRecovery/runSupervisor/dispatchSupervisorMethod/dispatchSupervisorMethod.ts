import type { SupervisorState } from '../supervisorState/supervisorState'
import type { Request, Runner } from '../../supervisorProtocol/supervisorProtocol'
import {
  handleConversationMethod,
  type ConversationMethodName,
} from '../../utils/handleConversationMethod/handleConversationMethod'
import { alive, groupAlive } from '../../utils/processAlive/processAlive'
import { conversationAttention } from '../../utils/conversationAttention/conversationAttention'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import {
  type Journal,
  saveJournal,
  transition,
} from '../../runtimeJournal/runtimeJournal'
import { randomUUID } from 'node:crypto'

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
    starting,
    withAgentLock,
    key,
    readAgent,
    resolveAgentId,
    reconcile,
    responses,
    stopConversation,
    workspace,
    handoffs,
  } = state
  const args = message.args ?? {}
  let value: unknown
  if (
    message.method === 'conversationInspect' ||
    message.method === 'conversationSend' ||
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
      value = await withAgentLock(id, async () => {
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
        await saveJournal({ root: props.root, journal })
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
          await saveJournal({ root: props.root, journal })
          return result
        } catch (error) {
          await saveJournal({
            root: props.root,
            journal: transition(journal, 'interrupted'),
          })
          throw error
        }
      })
    } finally {
      starting.delete(id)
    }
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
          journal: transition(entry.journal, 'interrupted'),
        })
        active.delete(id)
      }
      return result
    })
  } else if (message.method === 'inspectFeature') {
    const agentId = await resolveAgentId(args)
    value = await withAgentLock(key(String(args.featureId ?? ''), agentId), async () => {
      const recovered = await reconcile({ ...args, agentId })
      if (recovered.uncertain) {
        const agent = await readAgent(args)
        const items = (agent.messages ?? []).map((item) => ({
          id: item.id,
          type:
            item.role === 'user'
              ? 'userMessage'
              : item.role === 'agent'
                ? 'agentMessage'
                : 'errorMessage',
          text: item.text,
          ...(item.answers?.length ? { answers: item.answers } : {}),
        }))
        return {
          run: {
            id: `agent:${agent.id}`,
            taskId: '',
            planVersion: '',
            status: 'interrupted',
            startedAt: agent.createdAt,
            threadId: agent.threadId,
            agentId: agent.id,
          },
          history: { turns: items.length ? [{ items }] : [] },
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError:
            'An earlier agent process may still be running. Wait for it to exit before retrying; its last request may have partially completed.',
          model: agent.modelId,
          agent: { id: agent.id, name: agent.name },
        }
      } else {
        const result = await runner.inspectFeature(
          args as Parameters<Runner['inspectFeature']>[0],
        )
        const entry = active.get(key(String(args.featureId ?? ''), agentId))
        if (entry && !result.busy)
          return {
            ...result,
            busy: true,
            progress: 'Finishing response…',
            runtimeError: entry.error ?? result.runtimeError,
          }
        if (recovered.journal?.status === 'interrupted' && !result.busy)
          return {
            ...result,
            run: { ...result.run, status: 'interrupted' },
            runtimeError:
              'The previous agent run was interrupted. Check its work before sending another message.',
          }
        if (recovered.journal?.status === 'failed' && !result.busy)
          return { ...result, run: { ...result.run, status: 'failed' } }
        return result
      }
    })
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
