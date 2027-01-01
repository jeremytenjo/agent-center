import { spawn } from 'node:child_process'
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isAgentCenterError } from '../../../core/errors/AgentCenterError'
import {
  directoryFor,
  ping,
  request,
  socketFor,
} from './utils/supervisorSocket/supervisorSocket'
import { alive } from './utils/processAlive/processAlive'
import { privateDirectory } from './runtimeJournal/runtimeJournal'
import {
  runtimeStamp,
  ownerFor,
  methods,
  type Method,
  type Supervisor,
  type ConversationRunner,
} from './supervisorProtocol/supervisorProtocol'
import { runSupervisor } from './runSupervisor/runSupervisor'
export { runtimeStamp } from './supervisorProtocol/supervisorProtocol'
import type { MessageQueueRequest } from './utils/messageQueueCoordination/messageQueueRequest'
import type { MessageQueueView } from '../messageQueue/messageQueueStore/messageQueueStore'
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

async function waitUntilReady(props: {
  root: string
  attempts: number
}): Promise<boolean> {
  if (props.attempts <= 0) return false
  if (await ping({ root: props.root })) return true
  await delay(100)
  return waitUntilReady({ root: props.root, attempts: props.attempts - 1 })
}
const stampCheckedAt = new Map<string, number>()
/**
 * Shuts down a running supervisor whose stamp differs from this server's, so
 * the caller starts a current one. A busy supervisor refuses the restart and
 * keeps running; it is checked again on a later request.
 */
async function recycleIfOutdated(props: {
  root: string
  command?: string
  dshCommand?: string
}): Promise<boolean> {
  const checkedAt = stampCheckedAt.get(props.root) ?? 0
  if (Date.now() - checkedAt < 10_000) return false
  stampCheckedAt.set(props.root, Date.now())
  const expected = await runtimeStamp(props).catch(() => null)
  if (!expected) return false
  const running = await request({
    root: props.root,
    method: 'stamp',
    timeout: 2000,
  }).catch(() => null)
  if (running === expected && !(await bridgeGone({ root: props.root }))) return false
  try {
    await request({ root: props.root, method: 'restart', timeout: 15_000 })
  } catch {
    return false
  }
  for (let attempt = 0; attempt < 100; attempt++) {
    if (!(await ping({ root: props.root }))) return true
    await delay(50)
  }
  return false
}
/** Whether a URL's port accepts connections, without sending a request. */
function reachable(url: string): Promise<boolean> {
  let target: URL
  try {
    target = new URL(url)
  } catch {
    return Promise.resolve(false)
  }
  return new Promise((resolve) => {
    const socket = createConnection({
      host: target.hostname,
      port: Number(target.port) || (target.protocol === 'https:' ? 443 : 80),
    })
    const done = (value: boolean) => {
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(750, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

/**
 * True when the running supervisor still points its agents at a browser bridge
 * that no longer answers (the app that started it has quit) while this server
 * has a live one, so the supervisor should be replaced. A supervisor whose
 * bridge belongs to another running app is left alone.
 */
async function bridgeGone(props: { root: string }): Promise<boolean> {
  const ours = process.env.AGENT_CENTER_BROWSER_CONTROL_URL?.trim()
  if (!ours) return false
  const running = await request({
    root: props.root,
    method: 'bridge',
    timeout: 2000,
  }).catch(() => null)
  if (typeof running !== 'string' || running === ours) return false
  if (running && (await reachable(running))) return false
  return true
}

async function ensure(props: {
  root: string
  command?: string
  dshCommand?: string
  allowRepair?: boolean
}): Promise<void> {
  if ((await ping({ root: props.root })) && !(await recycleIfOutdated(props))) return
  const directory = directoryFor(props.root)
  await privateDirectory({ path: directory })
  const lock = join(directory, 'starting')
  let acquired = false
  try {
    await mkdir(lock, { mode: 0o700 })
    acquired = true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  if (acquired) {
    try {
      await writeFile(join(lock, 'owner.json'), JSON.stringify({ pid: process.pid }), {
        mode: 0o600,
      })
      if (await ping({ root: props.root })) return
      const owner = await readFile(ownerFor(props.root), 'utf8')
        .then((data) => JSON.parse(data) as { pid: number; root: string })
        .catch(() => null)
      const socketInfo = await lstat(socketFor(props.root)).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null
          throw error
        },
      )
      if (
        socketInfo &&
        (!owner ||
          owner.root !== props.root ||
          !Number.isInteger(owner.pid) ||
          owner.pid <= 1)
      )
        throw new Error(
          'Agent supervisor ownership is unknown. Its socket was left untouched to prevent a duplicate worker.',
        )
      if (owner?.root === props.root && Number.isInteger(owner.pid) && alive(owner.pid))
        throw new Error(
          'The agent supervisor is alive but unreachable. Its running work was not restarted.',
        )
      if (socketInfo && !socketInfo.isSocket())
        throw new Error('Agent supervisor socket path is not a socket.')
      await rm(socketFor(props.root), { force: true })
      const source = fileURLToPath(import.meta.url)
      const args = [
        '--import',
        'tsx',
        source,
        '--agent-runtime-supervisor',
        props.root,
        props.command ?? '',
        props.dshCommand ?? '',
      ]
      const child = spawn(process.execPath, args, {
        cwd: join(dirname(source), '../../../..'),
        detached: true,
        stdio: 'ignore',
        env: process.env,
      })
      child.unref()
      if (await waitUntilReady({ root: props.root, attempts: 100 })) return
      throw new Error('Agent runtime did not start; no message was sent.')
    } finally {
      await rm(lock, { recursive: true, force: true })
    }
  }
  if (await waitUntilReady({ root: props.root, attempts: 100 })) return
  const lockInfo = await lstat(lock).catch(() => null)
  const lockOwner = await readFile(join(lock, 'owner.json'), 'utf8')
    .then((data) => JSON.parse(data) as { pid: number })
    .catch(() => null)
  if (
    props.allowRepair !== false &&
    lockInfo?.isDirectory() &&
    !lockInfo.isSymbolicLink() &&
    Date.now() - lockInfo.mtimeMs > 15000 &&
    (!lockOwner || !Number.isInteger(lockOwner.pid) || !alive(lockOwner.pid))
  ) {
    await rm(lock, { recursive: true, force: true })
    return ensure({
      root: props.root,
      command: props.command,
      dshCommand: props.dshCommand,
      allowRepair: false,
    })
  }
  throw new Error(
    'Agent runtime startup is unavailable. Retry after checking the supervisor.',
  )
}

/**
 * A supervisor that is being replaced stops accepting connections before the
 * next one listens. A request that could not connect never reached it, so it is
 * safe to start the current supervisor and send it again.
 */
async function callSupervisor(props: {
  root: string
  command?: string
  dshCommand?: string
  method: Method
  args: unknown
}): Promise<any> {
  const { method, args, ...supervisor } = props
  for (let attempt = 0; ; attempt++) {
    await ensure(supervisor)
    try {
      return await request({ root: props.root, method, args })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      const beforeDispatch =
        isAgentCenterError(error) && error.details?.runtimeRestarting === true
      const readInterrupted =
        (method === 'conversationInspect' || method === 'inspect') &&
        (code === 'EPIPE' || code === 'ECONNRESET' || code === 'AC_RUNTIME_NO_REPLY')
      if (
        attempt >= 2 ||
        (!beforeDispatch &&
          !readInterrupted &&
          code !== 'ECONNREFUSED' &&
          code !== 'ENOENT')
      )
        throw error
      await delay(100)
    }
  }
}

export function createRuntimeSupervisor(props: {
  root: string
  command?: string
  dshCommand?: string
}): Supervisor {
  return new Proxy({ close: () => undefined } as unknown as Supervisor, {
    get(target, property) {
      if (property === 'close') return target.close
      if (typeof property !== 'string' || !methods.includes(property as Method))
        return undefined
      return (args: unknown) =>
        callSupervisor({ ...props, method: property as Method, args })
    },
  })
}

/**
 * Recycle the detached runtime supervisor so it loads the code that is running
 * now instead of whatever build happened to start it. Refuses while an agent is
 * still working; the caller can retry once it finishes.
 */
export async function restartRuntimeSupervisor(props: {
  root: string
  command?: string
  dshCommand?: string
}): Promise<void> {
  if (await ping({ root: props.root })) {
    try {
      await request({ root: props.root, method: 'restart', timeout: 15_000 })
    } catch (error) {
      // A supervisor started before this build does not know the restart
      // operation. Stopping its owner process lets the next start load this
      // build; the refresh action is only offered while the setup chat is idle.
      const stale =
        error instanceof Error &&
        (error.message === 'Unknown agent runtime operation.' ||
          error.message.includes('out of date'))
      if (!stale) throw error
      const owner = await readFile(ownerFor(props.root), 'utf8')
        .then((data) => JSON.parse(data) as { pid?: unknown })
        .catch(() => null)
      if (!owner || !Number.isInteger(owner.pid) || Number(owner.pid) <= 1) throw error
      try {
        process.kill(Number(owner.pid), 'SIGTERM')
      } catch (killError) {
        if ((killError as NodeJS.ErrnoException).code !== 'ESRCH') throw killError
      }
    }
    for (let attempt = 0; attempt < 100; attempt++) {
      if (!(await ping({ root: props.root }))) break
      await delay(50)
    }
  }
  await ensure(props)
}

export function createConversationRuntimeSupervisor(props: {
  root: string
  command?: string
  dshCommand?: string
}): Pick<
  ConversationRunner,
  | 'inspect'
  | 'send'
  | 'stop'
  | 'rename'
  | 'inbox'
  | 'remove'
  | 'answerQuestion'
  | 'respondToApproval'
  | 'close'
> & {
  continueQueued: (args: { conversationId: string }) => Promise<{ delivered: boolean }>
  /**
   * Sends a typed message, or queues it behind messages already waiting or
   * while the agent is busy, so messages from several devices keep their order.
   */
  sendOrQueue: (
    args: Parameters<ConversationRunner['send']>[0],
  ) => Promise<{ delivered: boolean; queued?: boolean }>
  /** The same for a feature's chat agent. */
  sendFeatureOrQueue: (args: Parameters<Supervisor['sendFeature']>[0]) => Promise<unknown>
  /** The server message queue of a conversation or feature agent, in this root's supervisor. */
  messageQueue: (
    args: MessageQueueRequest,
  ) => Promise<MessageQueueView & { delivered: boolean }>
} {
  const call = (method: Method, args: unknown) =>
    callSupervisor({ ...props, method, args })
  return {
    inspect: (args) => call('conversationInspect', args),
    rename: (args) => call('conversationRename', args),
    inbox: (args) => call('conversationInbox', args),
    remove: (args) => call('conversationDelete', args),
    answerQuestion: (args) => call('conversationAnswerQuestion', args),
    respondToApproval: (args) => call('conversationRespondApproval', args),
    send: (args) => call('conversationSend', args),
    continueQueued: (args) => call('conversationContinueQueued', args),
    messageQueue: (args) => call('messageQueue', args),
    sendOrQueue: (args) => call('conversationSend', { ...args, queueIfBusy: true }),
    sendFeatureOrQueue: (args) => call('sendFeature', { ...args, queueIfBusy: true }),
    stop: (args) => call('conversationStop', args),
    close: () => undefined,
  }
}
if (process.argv[2] === '--agent-runtime-supervisor' && process.argv[3])
  void runSupervisor({
    root: process.argv[3],
    command: process.argv[4] || undefined,
    dshCommand: process.argv[5] || undefined,
  })
