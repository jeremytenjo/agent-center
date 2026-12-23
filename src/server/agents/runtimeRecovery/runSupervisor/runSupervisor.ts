import { type Request, methods, ownerFor } from '../supervisorProtocol/supervisorProtocol'

import { flushActivityQueue } from '../../../../core/activity/activityQueue/activityQueue'
import { transition, saveJournal } from '../runtimeJournal/runtimeJournal'

import { socketFor } from '../utils/supervisorSocket/supervisorSocket'

import { createServer } from 'node:net'
import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../../../../core/errors/AgentCenterError'

import { writeFile, access, rm } from 'node:fs/promises'
import {
  type SupervisorProps,
  createSupervisorState,
} from './supervisorState/supervisorState'
import { dispatchSupervisorMethod } from './dispatchSupervisorMethod/dispatchSupervisorMethod'

export async function runSupervisor(props: SupervisorProps): Promise<void> {
  const state = createSupervisorState(props)
  const {
    stamp,
    runner,
    conversations,
    genericActive,
    active,
    starting,
    locks,
    withAgentLock,
    monitor,
    workspace,
    handoffs,
  } = state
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
          const value = await dispatchSupervisorMethod(state, {
            method: message.method,
            args: message.args,
          })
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
