import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { z } from 'zod'

import { antigravityEnvironment } from './utils/antigravityEnvironment/antigravityEnvironment'
import {
  configureAntigravitySession,
  openAntigravitySession,
  type SessionOptions,
} from './utils/antigravitySession/antigravitySession'
import {
  configOptions,
  type permissionOptions,
  type AntigravityCall,
  type AntigravitySession,
} from './utils/antigravityWire/antigravityWire'
import { handleAntigravityLine } from './utils/handleAntigravityLine/handleAntigravityLine'

export type AntigravityPermission = {
  id: string
  requestId: string | number
  method: 'session/request_permission'
  kind: 'command' | 'file' | 'other'
  title: string
  command?: string
  cwd?: string
}

export type AntigravityDecision = 'accept' | 'acceptForSession' | 'decline'

export type AntigravityState = {
  activeSessionId: string | undefined
  closed: Error | undefined
  stopping: boolean
}

export function startAntigravity(props: {
  command: string
  cwd: string
  env?: NodeJS.ProcessEnv
  addDirs?: string[]
  /**
   * Restrict the terminal. Agent turns run without it for full file system
   * access; one-shot prompts and model discovery keep it.
   */
  sandbox?: boolean
  /**
   * Auto-approve all tool permission requests (`--dangerously-skip-permissions`),
   * matching Claude and Codex agent turns. Never set for read-only or discovery runs.
   */
  skipPermissions?: boolean
  onUpdate?: (update: Record<string, unknown>) => void
  onPermission?: (permission: AntigravityPermission) => void
  onQuestion?: (request: {
    id: string | number
    method: string
    questions: unknown[]
  }) => Promise<unknown>
  /** Permission requests the client answers itself, allowing them once, instead of asking. */
  autoApprove?: (permission: AntigravityPermission) => boolean
}) {
  const child = spawn(
    props.command,
    [
      'acp',
      ...(props.sandbox === false ? [] : ['--sandbox']),
      ...(props.skipPermissions ? ['--dangerously-skip-permissions'] : []),
      ...(props.addDirs ?? []).flatMap((directory) => ['--add-dir', directory]),
    ],
    {
      cwd: props.cwd,
      env: antigravityEnvironment({ env: props.env ?? process.env }),
      stdio: 'pipe',
    },
  )
  const processId = randomUUID()
  let nextId = 0
  let stderr = ''
  const state: AntigravityState = {
    activeSessionId: undefined,
    closed: undefined,
    stopping: false,
  }
  let killTimer: ReturnType<typeof setTimeout> | undefined
  let terminating = false
  const exited = new Promise<void>((resolve) => child.once('close', () => resolve()))
  const pending = new Map<
    number,
    {
      resolve: (value: unknown) => void
      reject: (error: Error) => void
    }
  >()
  const permissions: Permissions = new Map()

  const send = (message: Record<string, unknown>): void => {
    if (!state.closed && child.stdin.writable)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }
  const fail = (error: Error): void => {
    state.closed ??= error
    permissions.clear()
    pending.forEach((entry) => entry.reject(state.closed!))
    pending.clear()
  }

  const respondToApproval = (answer: { id: string; decision: AntigravityDecision }) =>
    answerPermission({ permissions, send, answer })

  createInterface({ input: child.stdout }).on('line', (line) =>
    handleAntigravityLine({
      line,
      state,
      processId,
      pending,
      permissions,
      send,
      respondToApproval,
      onUpdate: props.onUpdate,
      onPermission: props.onPermission,
      onQuestion: props.onQuestion,
      autoApprove: props.autoApprove,
    }),
  )
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + String(chunk)).slice(-4000)
  })
  child.on('error', fail)
  child.stdin.on('error', fail)
  child.on('close', (code, signal) => {
    clearTimeout(killTimer)
    fail(new Error(stderr.trim() || `Antigravity exited (${signal ?? String(code)}).`))
  })

  const call: AntigravityCall = (request) =>
    callAcp({ state, pending, send, id: ++nextId, request })

  const terminate = () => {
    if (terminating || child.exitCode !== null || child.signalCode !== null) return
    terminating = true
    clearTimeout(killTimer)
    child.kill()
    killTimer = setTimeout(() => child.kill('SIGKILL'), 2000)
    killTimer.unref()
  }

  return {
    child,
    approval: () => ({ approval: permissions.values().next().value?.approval ?? null }),
    respondToApproval,
    stop: () => {
      if (state.stopping || state.closed) return
      state.stopping = true
      if (!state.activeSessionId) {
        terminate()
        return
      }
      send({ method: 'session/cancel', params: { sessionId: state.activeSessionId } })
      permissions.forEach(({ approval }) => {
        send({ id: approval.requestId, result: { outcome: { outcome: 'cancelled' } } })
      })
      permissions.clear()
      killTimer = setTimeout(terminate, 1500)
      killTimer.unref()
    },
    openSession: async (options: SessionOptions) => {
      const { session } = await openAntigravitySession({ call, cwd: props.cwd, options })
      state.activeSessionId = session.sessionId
      return { session }
    },
    configure: (options: {
      session: AntigravitySession
      model: string
      effort?: string
      readOnly?: boolean
    }) => configureAntigravitySession({ call, ...options }),
    prompt: async (options: { sessionId: string; text: string; timeout?: number }) => ({
      result: z.object({ stopReason: z.string() }).parse(
        await call({
          method: 'session/prompt',
          params: {
            sessionId: options.sessionId,
            prompt: [{ type: 'text', text: options.text }],
          },
          timeout: options.timeout,
        }),
      ),
    }),
    close: () => {
      terminate()
      return exited
    },
  }
}

export function antigravitySessionModels(props: { session: AntigravitySession }) {
  const config = configOptions.safeParse(props.session.configOptions).data ?? []
  const catalog = props.session.models?.availableModels ?? []
  const model = config.find((option) => option.category === 'model')
  const effort = config.find((option) => option.category === 'thought_level')
  if (!model)
    return {
      models: catalog.map((item) => ({
        id: item.modelId,
        label: item.name,
        efforts: ['default'],
      })),
      defaultModel: props.session.models?.currentModelId,
    }
  const models = model.options.map((option) => {
    const efforts =
      effort?.options.flatMap((level) =>
        catalog.some((item) => item.modelId === `${option.value}-${level.value}`)
          ? [level.value]
          : [],
      ) ?? []
    return {
      id: option.value,
      label: option.name,
      efforts: efforts.length > 0 ? efforts : ['default'],
    }
  })
  return { models, defaultModel: model.currentValue }
}

type Permissions = Map<
  string,
  { approval: AntigravityPermission; options: z.infer<typeof permissionOptions> }
>

/** Answers a pending permission request with the closest option the agent offered. */
function answerPermission(props: {
  permissions: Permissions
  send: (message: Record<string, unknown>) => void
  answer: { id: string; decision: AntigravityDecision }
}): { answered: boolean } {
  const { answer } = props
  const request = props.permissions.get(answer.id)
  if (!request) return { answered: false }
  const kinds =
    answer.decision === 'decline'
      ? ['reject_once']
      : answer.decision === 'acceptForSession'
        ? ['allow_always', 'allow_once']
        : ['allow_once']
  const option = kinds
    .map((kind) => request.options.find((candidate) => candidate.kind === kind))
    .find(Boolean)
  props.permissions.delete(answer.id)
  props.send({
    id: request.approval.requestId,
    result: {
      outcome: option
        ? { outcome: 'selected', optionId: option.optionId }
        : { outcome: 'cancelled' },
    },
  })
  return { answered: true }
}

async function callAcp(props: {
  state: AntigravityState
  pending: Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >
  send: (message: Record<string, unknown>) => void
  id: number
  request: Parameters<AntigravityCall>[0]
}): Promise<unknown> {
  const { request, id } = props
  if (props.state.closed) throw props.state.closed
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await new Promise((resolve, reject) => {
      props.pending.set(id, { resolve, reject })
      if (request.timeout)
        timer = setTimeout(
          () => reject(new Error(`Antigravity timed out during ${request.method}.`)),
          request.timeout,
        )
      props.send({ id, method: request.method, params: request.params })
    })
  } finally {
    clearTimeout(timer)
    props.pending.delete(id)
  }
}
