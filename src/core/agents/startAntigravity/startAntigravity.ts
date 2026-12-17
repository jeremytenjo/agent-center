import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { z } from 'zod'

import { antigravityEnvironment } from './utils/antigravityEnvironment/antigravityEnvironment'

const wireObject = z.record(z.string(), z.unknown())
const rpcId = z.union([z.number(), z.string()])
const configOptions = z.array(
  z.object({
    id: z.string(),
    category: z.string().optional(),
    currentValue: z.string(),
    options: z.array(z.object({ value: z.string(), name: z.string() })),
  }),
)
const sessionSchema = z.object({
  sessionId: z.string().min(1),
  configOptions: z.array(z.unknown()).optional(),
  models: z
    .object({
      currentModelId: z.string(),
      availableModels: z.array(z.object({ modelId: z.string(), name: z.string() })),
    })
    .optional(),
})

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

type SessionOptions = {
  sessionId?: string
  systemPrompt?: string
  mcpServers?: {
    name: string
    command: string
    args: string[]
    env: Record<string, string>
  }[]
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
  let activeSessionId: string | undefined
  let closed: Error | undefined
  let stopping = false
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
  const permissionOptions = z.array(z.object({ kind: z.string(), optionId: z.string() }))
  const permissions = new Map<
    string,
    {
      approval: AntigravityPermission
      options: z.infer<typeof permissionOptions>
    }
  >()

  const send = (message: Record<string, unknown>): void => {
    if (!closed && child.stdin.writable)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }
  const fail = (error: Error): void => {
    closed ??= error
    permissions.clear()
    pending.forEach((entry) => entry.reject(closed!))
    pending.clear()
  }

  const respondToApproval = (answer: {
    id: string
    decision: AntigravityDecision
  }): { answered: boolean } => {
    const request = permissions.get(answer.id)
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
    permissions.delete(answer.id)
    send({
      id: request.approval.requestId,
      result: {
        outcome: option
          ? { outcome: 'selected', optionId: option.optionId }
          : { outcome: 'cancelled' },
      },
    })
    return { answered: true }
  }

  createInterface({ input: child.stdout }).on('line', (line) => {
    let message: Record<string, unknown>
    try {
      message = wireObject.parse(JSON.parse(line))
    } catch {
      return
    }
    if (message.jsonrpc !== '2.0') return
    const params = wireObject.safeParse(message.params).data
    if (message.method === 'session/update') {
      const update = wireObject.safeParse(params?.update).data
      if (update && activeSessionId && params?.sessionId === activeSessionId)
        props.onUpdate?.(update)
      return
    }
    if (typeof message.method === 'string') {
      const id = rpcId.safeParse(message.id).data
      if (id === undefined) return
      if (message.method !== 'session/request_permission') {
        send({ id, error: { code: -32601, message: 'Client method not supported.' } })
        return
      }
      const tool = wireObject.safeParse(params?.toolCall).data
      const options = permissionOptions.safeParse(params?.options).data
      if (
        !props.onPermission ||
        stopping ||
        !activeSessionId ||
        params?.sessionId !== activeSessionId ||
        !tool ||
        !options
      ) {
        send({ id, result: { outcome: { outcome: 'cancelled' } } })
        return
      }
      const input = wireObject.safeParse(tool.rawInput).data
      const approval: AntigravityPermission = {
        requestId: id,
        id: `antigravity:${processId}:${String(id)}`,
        method: 'session/request_permission',
        ...(typeof input?.command === 'string' ? { command: input.command } : {}),
        ...(typeof input?.cwd === 'string' ? { cwd: input.cwd } : {}),
        title:
          typeof tool.title === 'string'
            ? tool.title
            : 'Antigravity requested permission',
        kind:
          tool.kind === 'execute'
            ? 'command'
            : ['edit', 'delete', 'move'].includes(String(tool.kind))
              ? 'file'
              : 'other',
      }
      permissions.set(approval.id, { approval, options })
      if (props.autoApprove?.(approval)) {
        respondToApproval({ id: approval.id, decision: 'accept' })
        return
      }
      props.onPermission(approval)
      return
    }
    if (typeof message.id !== 'number') return
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    const error = wireObject.safeParse(message.error).data
    if (error) {
      entry.reject(
        new Error(
          error.code === -32000
            ? 'Sign in to Antigravity with agy acp --login, then try again.'
            : typeof error.message === 'string'
              ? error.message
              : 'Antigravity ACP request failed.',
        ),
      )
    } else entry.resolve(message.result)
  })
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + String(chunk)).slice(-4000)
  })
  child.on('error', fail)
  child.stdin.on('error', fail)
  child.on('close', (code, signal) => {
    clearTimeout(killTimer)
    fail(new Error(stderr.trim() || `Antigravity exited (${signal ?? String(code)}).`))
  })

  const call = async (request: {
    method: string
    params: unknown
    timeout?: number
  }): Promise<unknown> => {
    if (closed) throw closed
    const id = ++nextId
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject })
        if (request.timeout)
          timer = setTimeout(
            () => reject(new Error(`Antigravity timed out during ${request.method}.`)),
            request.timeout,
          )
        send({ id, method: request.method, params: request.params })
      })
    } finally {
      clearTimeout(timer)
      pending.delete(id)
    }
  }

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
      if (stopping || closed) return
      stopping = true
      if (!activeSessionId) {
        terminate()
        return
      }
      send({ method: 'session/cancel', params: { sessionId: activeSessionId } })
      permissions.forEach(({ approval }) => {
        send({ id: approval.requestId, result: { outcome: { outcome: 'cancelled' } } })
      })
      permissions.clear()
      killTimer = setTimeout(terminate, 1500)
      killTimer.unref()
    },
    openSession: async (options: SessionOptions) => {
      const initialized = z
        .object({
          protocolVersion: z.literal(1),
          agentCapabilities: z
            .object({
              sessionCapabilities: z.object({ resume: wireObject.optional() }).optional(),
            })
            .optional(),
        })
        .parse(
          await call({
            method: 'initialize',
            params: {
              protocolVersion: 1,
              clientCapabilities: {},
              clientInfo: {
                name: 'agent-center',
                title: 'Agent Center',
                version: '0.1.0',
              },
            },
            timeout: 30_000,
          }),
        )
      const resume =
        options.sessionId && initialized.agentCapabilities?.sessionCapabilities?.resume
      const raw = await call({
        method: resume
          ? 'session/resume'
          : options.sessionId
            ? 'session/load'
            : 'session/new',
        params: {
          cwd: props.cwd,
          mcpServers:
            options.mcpServers?.map((server) => ({
              name: server.name,
              command: server.command,
              args: server.args,
              env: Object.entries(server.env).map(([name, value]) => ({ name, value })),
            })) ?? [],
          ...(options.sessionId ? { sessionId: options.sessionId } : {}),
          ...(options.systemPrompt
            ? {
                _meta: {
                  antigravity: { systemPrompt: { append: options.systemPrompt } },
                },
              }
            : {}),
        },
        timeout: 30_000,
      })
      const session = sessionSchema.parse(
        options.sessionId
          ? { sessionId: options.sessionId, ...wireObject.parse(raw) }
          : raw,
      )
      activeSessionId = session.sessionId
      return { session }
    },
    configure: async (options: {
      session: z.infer<typeof sessionSchema>
      model: string
      effort?: string
      readOnly?: boolean
    }) => {
      let config = configOptions.safeParse(options.session.configOptions).data ?? []
      const setConfig = async (option: { id: string; value: string }) => {
        const response = await call({
          method: 'session/set_config_option',
          params: {
            sessionId: options.session.sessionId,
            configId: option.id,
            value: option.value,
          },
          timeout: 30_000,
        })
        config =
          configOptions.safeParse(wireObject.safeParse(response).data?.configOptions)
            .data ?? config
      }
      const modelOption = config.find((option) => option.category === 'model')
      if (modelOption?.options.some((option) => option.value === options.model)) {
        if (modelOption.currentValue !== options.model)
          await setConfig({ id: modelOption.id, value: options.model })
        const effort = config.find((option) => option.category === 'thought_level')
        if (
          effort &&
          options.effort &&
          effort.currentValue !== options.effort &&
          effort.options.some((option) => option.value === options.effort)
        )
          await setConfig({ id: effort.id, value: options.effort })
      } else if (options.model !== options.session.models?.currentModelId) {
        await call({
          method: 'session/set_model',
          params: { sessionId: options.session.sessionId, modelId: options.model },
          timeout: 30_000,
        })
      }
      if (options.readOnly) {
        await call({
          method: 'session/set_mode',
          params: { sessionId: options.session.sessionId, modeId: 'plan' },
          timeout: 30_000,
        })
      }
    },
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

export function antigravitySessionModels(props: {
  session: z.infer<typeof sessionSchema>
}) {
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
