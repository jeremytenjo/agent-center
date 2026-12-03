import { flushActivityQueue } from '../../../core/activity/activityQueue/activityQueue'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  access,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadFeatureBundle } from '../../../core/features/loadFeatureBundle/loadFeatureBundle'
import {
  ERROR_CODES,
  AgentCenterError,
  isAgentCenterError,
  type ErrorCode,
} from '../../../core/errors/AgentCenterError'
import {
  featureAgentById,
  readFeatureAgents,
} from '../../../core/agents/featureAgents/featureAgents'
import { createAgentRunner } from '../agentRunner/agentRunner'
import { createConversationRunner } from '../conversationRunner/conversationRunner'

const methods = [
  'launch',
  'reconcile',
  'inspect',
  'send',
  'inspectFeature',
  'respondToApproval',
  'answerQuestion',
  'sendFeature',
  'stopAgent',
  'readAgentHistory',
  'featureAgentBusy',
  'setModel',
  'deleteAgent',
  'conversationInspect',
  'conversationSend',
  'conversationStop',
  'conversationRename',
  'conversationInbox',
  'conversationDelete',
  'conversationAnswerQuestion',
  'conversationRespondApproval',
] as const
type Method = (typeof methods)[number]
type Runner = ReturnType<typeof createAgentRunner>
type Supervisor = {
  [K in Exclude<keyof Runner, 'close'>]: (
    ...args: Parameters<Runner[K]>
  ) => Promise<Awaited<ReturnType<Runner[K]>>>
} & { close: () => void }
type ConversationRunner = ReturnType<typeof createConversationRunner>
type Journal = {
  version: 1
  runId: string
  featureId: string
  agentId: string
  ownerPid: number
  status: 'starting' | 'running' | 'completed' | 'failed' | 'interrupted'
  startedAt: string
  updatedAt: string
  events: { type: string; at: string }[]
}
type Request = {
  method: Method | 'ping' | 'restart' | 'stamp' | 'bridge'
  args?: Record<string, unknown>
}
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))
const digest = (value: string): string =>
  createHash('sha256').update(value).digest('hex').slice(0, 24)
/**
 * Identifies the code and settings environment a supervisor runs with. A
 * supervisor outlives app restarts, so the server compares its own stamp with
 * the running one and recycles an idle supervisor that was started from older
 * code or without the current settings roots.
 */
const sourceRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')
/**
 * Endpoints each running app or dev server sets for itself. Two servers for the
 * same repository (the desktop app and an Agent Center preview of it) always
 * differ here, so these never mark a supervisor outdated; otherwise each server
 * would restart the other's supervisor and drop its in-flight requests.
 * A supervisor whose browser bridge has gone away is replaced separately.
 */
const instanceEnvKeys = new Set([
  'AGENT_CENTER_URL',
  'AGENT_CENTER_BROWSER_CONTROL_URL',
  'AGENT_CENTER_BROWSER_CONTROL_TOKEN',
  'AGENT_CENTER_INSPECTOR_URL',
  'AGENT_CENTER_INSPECTOR_PRELOAD',
])
export async function runtimeStamp(props: {
  command?: string
  dshCommand?: string
}): Promise<string> {
  const entries = await readdir(sourceRoot, { recursive: true, withFileTypes: true })
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name)
        const info = await lstat(path).catch(() => null)
        return info ? `${relative(sourceRoot, path)}:${info.mtimeMs}:${info.size}` : ''
      }),
  )
  const env = Object.entries(process.env)
    .filter(
      ([key]) =>
        (key.startsWith('AGENT_CENTER_') || key.startsWith('AC_')) &&
        !instanceEnvKeys.has(key),
    )
    .sort(([a], [b]) => a.localeCompare(b))
  return digest(
    JSON.stringify({
      code: files.sort(),
      env,
      command: props.command ?? '',
      dshCommand: props.dshCommand ?? '',
    }),
  )
}
const directoryFor = (root: string): string =>
  join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${digest(root)}`)
const socketFor = (root: string): string => join(directoryFor(root), 'socket')
const ownerFor = (root: string): string => join(directoryFor(root), 'owner.json')
const journalFor = (root: string, featureId: string, agentId: string): string =>
  join(
    root,
    '.agent-center',
    'agent-runtime',
    `${digest(`${featureId}/${agentId}`)}.json`,
  )
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}
const groupAlive = (pid: number): boolean => {
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function privateDirectory(props: { path: string }): Promise<void> {
  await mkdir(props.path, { recursive: true, mode: 0o700 })
  const info = await lstat(props.path)
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (process.getuid && info.uid !== process.getuid()) ||
    (info.mode & 0o077) !== 0
  )
    throw new Error('Agent runtime directory is not private or is owned by another user.')
}

async function checkJournalBoundary(props: {
  root: string
  create: boolean
}): Promise<boolean> {
  const base = join(props.root, '.agent-center')
  try {
    if (props.create) await mkdir(base, { recursive: true, mode: 0o700 })
    const info = await lstat(base)
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error(
        'Agent runtime storage must be a real directory inside the repository.',
      )
    const relativePath = relative(await realpath(props.root), await realpath(base))
    if (
      relativePath === '..' ||
      relativePath.startsWith('../') ||
      isAbsolute(relativePath)
    )
      throw new Error('Agent runtime storage is outside the repository.')
    return true
  } catch (error) {
    if (!props.create && (error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function readJournal(props: {
  root: string
  featureId: string
  agentId: string
}): Promise<Journal | null> {
  try {
    if (!(await checkJournalBoundary({ root: props.root, create: false }))) return null
    const directory = dirname(journalFor(props.root, props.featureId, props.agentId))
    const info = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!info) return null
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error('Agent runtime storage is not a real directory.')
    const path = journalFor(props.root, props.featureId, props.agentId)
    const journalInfo = await lstat(path)
    if (!journalInfo.isFile() || journalInfo.isSymbolicLink())
      throw new Error('Agent runtime journal is not a regular file.')
    const value = JSON.parse(await readFile(path, 'utf8')) as Journal
    if (
      value.version !== 1 ||
      value.featureId !== props.featureId ||
      value.agentId !== props.agentId ||
      !Number.isInteger(value.ownerPid) ||
      value.ownerPid <= 1 ||
      !['starting', 'running', 'completed', 'failed', 'interrupted'].includes(
        value.status,
      ) ||
      typeof value.runId !== 'string' ||
      !Array.isArray(value.events)
    )
      throw new Error('Invalid agent runtime journal.')
    return value
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error(
      `Cannot read agent runtime journal: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}
async function saveJournal(props: { root: string; journal: Journal }): Promise<void> {
  const path = journalFor(props.root, props.journal.featureId, props.journal.agentId)
  await checkJournalBoundary({ root: props.root, create: true })
  await privateDirectory({ path: dirname(path) })
  const temp = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, JSON.stringify(props.journal), { mode: 0o600, flag: 'wx' })
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true }).catch(() => undefined)
  }
}
const transition = (journal: Journal, status: Journal['status']): Journal => {
  const at = new Date().toISOString()
  return {
    ...journal,
    status,
    updatedAt: at,
    events: [...journal.events, { type: status, at }].slice(-1000),
  }
}

function request(props: {
  root: string
  method: Method | 'ping' | 'restart' | 'stamp' | 'bridge'
  args?: unknown
  timeout?: number
}): Promise<any> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketFor(props.root))
    let buffer = ''
    const timer = setTimeout(
      () =>
        socket.destroy(
          new Error('Agent runtime request timed out; its outcome may be unknown.'),
        ),
      props.timeout ?? 45000,
    )
    socket.setEncoding('utf8')
    socket.on('connect', () =>
      socket.write(`${JSON.stringify({ method: props.method, args: props.args })}\n`),
    )
    socket.on('data', (chunk: string) => {
      buffer += chunk
      if (buffer.length > 50_000_000) {
        socket.destroy(new Error('Agent runtime response exceeded the limit.'))
        return
      }
      const newline = buffer.indexOf('\n')
      if (newline < 0) return
      clearTimeout(timer)
      socket.end()
      try {
        const response = JSON.parse(buffer.slice(0, newline)) as {
          value?: unknown
          error?:
            | string
            | { message: string; code?: string; details?: Record<string, unknown> }
        }
        // A supervisor started before this build answers with this message for a
        // method it does not know, so the fix is to restart it after its runs end.
        const staleMessage =
          'The running agent supervisor is out of date. After its active agents finish, restart the supervisor to use this conversation.'
        if (!response.error) resolve(response.value)
        else if (typeof response.error === 'string')
          reject(
            new Error(
              response.error === 'Unknown agent runtime operation.'
                ? staleMessage
                : response.error,
            ),
          )
        else if (response.error.message === 'Unknown agent runtime operation.')
          reject(new Error(staleMessage))
        else if (
          response.error.code &&
          Object.values(ERROR_CODES).includes(response.error.code as ErrorCode)
        )
          reject(
            new AgentCenterError({
              code: response.error.code as ErrorCode,
              message: response.error.message,
              details: response.error.details,
            }),
          )
        else reject(new Error(response.error.message))
      } catch (error) {
        reject(error)
      }
    })
    socket.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    socket.on('end', () => {
      clearTimeout(timer)
      if (!buffer.includes('\n'))
        reject(
          Object.assign(
            new Error('Agent runtime disconnected; its outcome may be unknown.'),
            { code: 'AC_RUNTIME_NO_REPLY' },
          ),
        )
    })
  })
}
async function ping(props: { root: string }): Promise<boolean> {
  try {
    return (
      (await request({ root: props.root, method: 'ping', timeout: 750 })) === props.root
    )
  } catch {
    return false
  }
}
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
> {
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
    stop: (args) => call('conversationStop', args),
    close: () => undefined,
  }
}

async function runSupervisor(props: {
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
      }).catch(() => undefined)
    })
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
            const conversationId = String(args.conversationId ?? '')
            value = await withAgentLock(`conversation/${conversationId}`, async () => {
              let journal = await readJournal({
                root: props.root,
                featureId: '@conversation',
                agentId: conversationId,
              })
              const uncertain = Boolean(
                journal &&
                ['starting', 'running'].includes(journal.status) &&
                journal.ownerPid !== process.pid &&
                (alive(journal.ownerPid) || groupAlive(journal.ownerPid)),
              )
              if (
                journal &&
                ['starting', 'running'].includes(journal.status) &&
                journal.ownerPid !== process.pid &&
                !uncertain
              ) {
                journal = transition(journal, 'interrupted')
                await saveJournal({ root: props.root, journal })
              }
              if (message.method === 'conversationInspect') {
                const state = await conversations.inspect({ conversationId })
                if (uncertain)
                  return {
                    ...state,
                    busy: false,
                    ownershipUncertain: true,
                    runtimeError:
                      'An earlier agent process may still be running. Wait for it to exit before sending another message.',
                  }
                const entry = genericActive.get(conversationId)
                if (entry && !state.busy) {
                  const result = state.conversation.messages
                    .slice(entry.baseline)
                    .filter((item) => item.role === 'agent' || item.role === 'error')
                    .at(-1)
                  if (!result)
                    return { ...state, busy: true, progress: 'Finishing response…' }
                  await saveJournal({
                    root: props.root,
                    journal: transition(
                      entry.journal,
                      result.role === 'agent' ? 'completed' : 'failed',
                    ),
                  })
                  genericActive.delete(conversationId)
                }
                if (journal?.status === 'interrupted' && !state.busy)
                  return {
                    ...state,
                    runtimeError:
                      'The previous agent run was interrupted. Check its work before sending another message.',
                  }
                return state
              }
              if (message.method === 'conversationRename')
                return conversations.rename({
                  conversationId,
                  title: String(args.title ?? ''),
                })
              if (message.method === 'conversationInbox')
                return conversations.inbox({
                  conversationId,
                  action: args.action as Parameters<
                    typeof conversations.inbox
                  >[0]['action'],
                })
              if (message.method === 'conversationDelete') {
                if (genericActive.has(conversationId))
                  throw new AgentCenterError({
                    code: ERROR_CODES.conflict,
                    message:
                      'This conversation is still responding. Stop it before deleting.',
                  })
                const removed = await conversations.remove({ conversationId })
                await rm(journalFor(props.root, '@conversation', conversationId), {
                  force: true,
                }).catch(() => undefined)
                return removed
              }
              if (uncertain)
                throw new Error(
                  'An earlier agent process may still own this conversation. Wait for it to exit before continuing.',
                )
              if (message.method === 'conversationAnswerQuestion')
                return conversations.answerQuestion({
                  conversationId,
                  questionId: String(args.questionId ?? ''),
                  answer: args.answer,
                })
              if (message.method === 'conversationRespondApproval')
                return conversations.respondToApproval({
                  conversationId,
                  approvalId: String(args.approvalId ?? ''),
                  decision: args.decision as 'accept' | 'acceptForSession' | 'decline',
                })
              if (message.method === 'conversationStop') {
                const result = await conversations.stop({ conversationId })
                if (journal)
                  await saveJournal({
                    root: props.root,
                    journal: transition(journal, 'interrupted'),
                  })
                genericActive.delete(conversationId)
                return result
              }
              if (
                genericActive.has(conversationId) ||
                conversations.busy({ conversationId })
              )
                throw new AgentCenterError({
                  code: ERROR_CODES.conflict,
                  message:
                    'This conversation is still responding. Try again when it finishes.',
                })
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
                const result = await conversations.send({
                  conversationId,
                  message: String(args.message ?? ''),
                  attachments: args.attachments as
                    | { name: string; data: string }[]
                    | undefined,
                })
                next = transition(next, 'running')
                genericActive.set(conversationId, {
                  journal: next,
                  baseline: before.conversation.messages.length,
                })
                await saveJournal({ root: props.root, journal: next })
                return result
              } catch (error) {
                // A refused send never started a run, so nothing was interrupted.
                await saveJournal({
                  root: props.root,
                  journal: transition(next, 'failed'),
                })
                throw error
              }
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
      runner.close()
      conversations.close()
      await flushActivityQueue({ root: props.root }).flushed
      process.exit()
    })
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}
if (process.argv[2] === '--agent-runtime-supervisor' && process.argv[3])
  void runSupervisor({
    root: process.argv[3],
    command: process.argv[4] || undefined,
    dshCommand: process.argv[5] || undefined,
  })
