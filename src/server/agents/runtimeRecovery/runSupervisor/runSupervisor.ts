import {
  runtimeStamp,
  type ConversationRunner,
  type Request,
  methods,
  type Runner,
  ownerFor,
} from '../supervisorProtocol/supervisorProtocol'
import { createAgentRunner } from '../../agentRunner/agentRunner'
import { createConversationRunner } from '../../conversationRunner/conversationRunner'
import { flushActivityQueue } from '../../../../core/activity/activityQueue/activityQueue'
import {
  type Journal,
  readJournal,
  transition,
  saveJournal,
} from '../runtimeJournal/runtimeJournal'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { featureAgentById } from '../../../../core/agents/featureAgents/featureAgents'
import { readFeatureAgents } from '../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { alive, groupAlive } from '../utils/processAlive/processAlive'
import { randomUUID } from 'node:crypto'
import { createWorkspaceCoordinator } from '../utils/workspaceCoordination/workspaceCoordination'
import { startHandoffRuntime } from '../utils/startHandoffRuntime/startHandoffRuntime'
import { directoryFor, socketFor } from '../utils/supervisorSocket/supervisorSocket'
import { createHandoffRuntimePort } from '../utils/handoffRuntimePort/handoffRuntimePort'
import { createServer } from 'node:net'
import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../../../../core/errors/AgentCenterError'
import {
  handleConversationMethod,
  type ConversationMethodName,
} from '../utils/handleConversationMethod/handleConversationMethod'
import { conversationAttention } from '../utils/conversationAttention/conversationAttention'
import { writeFile, access, rm } from 'node:fs/promises'

export async function runSupervisor(props: {
  root: string
  command?: string
  dshCommand?: string
}): Promise<void> {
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
  void workspace.drainQueue()
  const tick = setInterval(() => {
    active.forEach((entry) => {
      void monitor(entry)
    })
    genericActive.forEach((entry, id) => {
      void withAgentLock(`conversation/${id}`, async () => {
        if (genericActive.get(id) !== entry) return
        const state = await conversations.inspect({ conversationId: id })
        if (state.busy) return
        const result = state.conversation.messages
          .slice(entry.baseline)
          .filter((item) => item.role === 'agent' || item.role === 'error')
          .at(-1)
        await saveJournal({
          root: props.root,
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
        void handoffs.kick()
      }).catch(() => undefined)
    })
    void workspace.drainQueue()
  }, 1500)
  tick.unref()
  let retiring = false
  const connections = new Set<import('node:net').Socket>()
  const server = createServer((socket) => {
    connections.add(socket)
    socket.once('close', () => connections.delete(socket))
    socket.setEncoding('utf8')
    let buffer = ''
    socket.on('data', (chunk: string) => {
      buffer += chunk
      if (buffer.length > 50_000_000) {
        socket.destroy()
        return
      }
      const newline = buffer.indexOf('\n')
      if (newline < 0) return
      const line = buffer.slice(0, newline)
      buffer = ''
      void (async () => {
        try {
          const message = JSON.parse(line) as Request
          if (message.method === 'ping') {
            socket.end(`${JSON.stringify({ value: props.root })}\n`)
            return
          }
          if (message.method === 'stamp') {
            socket.end(`${JSON.stringify({ value: await stamp })}\n`)
            return
          }
          if (message.method === 'bridge') {
            socket.end(
              `${JSON.stringify({ value: process.env.AGENT_CENTER_BROWSER_CONTROL_URL?.trim() ?? '' })}\n`,
            )
            return
          }
          // Decline new work before dispatch once restart has been accepted.
          // The client may safely retry this response even for mutations.
          if (retiring)
            throw new AgentCenterError({
              code: ERROR_CODES.conflict,
              message: 'The agent runtime is being replaced.',
              details: { runtimeRestarting: true },
            })
          if (message.method === 'restart') {
            if (
              active.size > 0 ||
              genericActive.size > 0 ||
              starting.size > 0 ||
              locks.size > 0
            )
              throw new AgentCenterError({
                code: ERROR_CODES.conflict,
                message:
                  'An agent is still running. Wait for it to finish before restarting the runtime.',
              })
            retiring = true
            socket.end(`${JSON.stringify({ value: { restarted: true } })}\n`, shutdown)
            return
          }
          if (!methods.includes(message.method))
            throw new Error('Unknown agent runtime operation.')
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
                    message:
                      'This agent is still responding. Try again when it finishes.',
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
                      : await runner.sendFeature(
                          args as Parameters<Runner['sendFeature']>[0],
                        )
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
            value = await withAgentLock(
              key(String(args.featureId ?? ''), agentId),
              async () => {
                const recovered = await reconcile({ ...args, agentId })
                return (
                  recovered.uncertain ||
                  runner.featureAgentBusy(
                    args as Parameters<Runner['featureAgentBusy']>[0],
                  )
                )
              },
            )
          } else if (message.method === 'reconcile') {
            const run = args.run as { id: string; agentId?: string; status: string }
            const runArgs = {
              featureId: args.featureId,
              agentId: run.agentId,
              runId: run.id,
            }
            const agentId = await resolveAgentId(runArgs)
            value = await withAgentLock(
              key(String(args.featureId ?? ''), agentId),
              async () => {
                const recovered = await reconcile({ ...runArgs, agentId })
                return recovered.uncertain
                  ? run
                  : runner.reconcile(args as Parameters<Runner['reconcile']>[0])
              },
            )
          } else if (message.method === 'inspect' || message.method === 'send') {
            const agentId = await resolveAgentId(args)
            value = await withAgentLock(
              key(String(args.featureId ?? ''), agentId),
              async () => {
                const recovered = await reconcile({ ...args, agentId })
                if (recovered.uncertain)
                  throw new Error(
                    'An earlier agent process may still own this session. Wait for it to exit before continuing.',
                  )
                const fn = runner[message.method as 'inspect' | 'send'] as (
                  args: never,
                ) => unknown
                return fn(args as never)
              },
            )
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
            value = await withAgentLock(
              key(String(args.featureId ?? ''), agentId),
              async () => {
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
              },
            )
          } else {
            if (
              ['setModel', 'deleteAgent', 'readAgentHistory'].includes(message.method)
            ) {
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
          socket.end(`${JSON.stringify({ value })}\n`)
        } catch (error) {
          const failure = isAgentCenterError(error)
            ? { message: error.message, code: error.code, details: error.details }
            : {
                message: error instanceof Error ? error.message : 'Agent runtime failed.',
              }
          socket.end(`${JSON.stringify({ error: failure })}\n`)
        }
      })()
    })
    socket.on('error', () => undefined)
  })
  await writeFile(
    ownerFor(props.root),
    JSON.stringify({ root: props.root, pid: process.pid }),
    {
      mode: 0o600,
    },
  )
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(socketFor(props.root), resolve)
  })
  const cleanup = setInterval(() => {
    void access(props.root).catch(() => shutdown())
  }, 5000)
  cleanup.unref()
  let shuttingDown = false
  const shutdown = (): void => {
    if (shuttingDown) return
    shuttingDown = true
    retiring = true
    clearInterval(tick)
    clearInterval(cleanup)
    // Stop taking connections and give up the socket and owner record first,
    // so the next request starts a current supervisor instead of waiting here.
    // The listener can still decline requests while the owner is released.
    // Node unlinks its Unix socket on close. An explicit unlink could remove
    // a replacement supervisor's listening socket.
    void rm(ownerFor(props.root), { force: true }).finally(async () => {
      const deadline = setTimeout(
        () => connections.forEach((connection) => connection.destroy()),
        10_000,
      )
      deadline.unref()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      clearTimeout(deadline)
      await handoffs.close()
      runner.close()
      conversations.close()
      await flushActivityQueue({ root: props.root }).flushed
      process.exit()
    })
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}
