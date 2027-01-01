import { ownerFor } from '../supervisorProtocol/supervisorProtocol'
import { flushActivityQueue } from '../../../../core/activity/activityQueue/activityQueue'
import { socketFor } from '../utils/supervisorSocket/supervisorSocket'
import { createServer } from 'node:net'
import { writeFile, access, rm } from 'node:fs/promises'
import {
  type SupervisorProps,
  createSupervisorState,
} from './supervisorState/supervisorState'
import { settleConversationRun } from './utils/settleConversationRun/settleConversationRun'
import {
  answerSupervisorRequest,
  type SupervisorLifecycle,
} from './utils/answerSupervisorRequest/answerSupervisorRequest'

export async function runSupervisor(props: SupervisorProps): Promise<void> {
  const state = createSupervisorState(props)
  const {
    runner,
    conversations,
    genericActive,
    active,
    withAgentLock,
    monitor,
    workspace,
    handoffs,
    messageQueue,
  } = state
  void workspace.drainQueue()
  void messageQueue.drain()
  const tick = setInterval(() => {
    active.forEach((entry) => {
      void monitor(entry)
    })
    genericActive.forEach((entry, id) => {
      void withAgentLock(`conversation/${id}`, () =>
        settleConversationRun({ state, conversationId: id, entry }),
      ).catch(() => undefined)
    })
    void workspace.drainQueue()
    void messageQueue.drain()
  }, 1500)
  tick.unref()
  const lifecycle: SupervisorLifecycle = { retiring: false, shutdown: () => shutdown() }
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
      void answerSupervisorRequest({ state, lifecycle, socket, line })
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
    lifecycle.retiring = true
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
