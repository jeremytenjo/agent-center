import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { codexSignInRequiredMessage } from '../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import {
  agentModelRuntimeError,
  connectedModelChoice,
  createAgentModelConnection,
  readAgentModelSettings,
  type AgentModelConnection,
} from '../agentModelSettings/agentModelSettings'
import { runAntigravityPrompt } from '../runAntigravityPrompt/runAntigravityPrompt'
import { runClaudePrompt } from '../runClaudePrompt/runClaudePrompt'
import { codexSandboxMode } from '../codexSandboxMode/codexSandboxMode'

/**
 * Lets the model read files, never change them: the run root plus `addDirs`.
 * Claude Code takes its read-only tool set as `claudeArgs`.
 */
export type ReadOnlyAccess = { addDirs: string[]; claudeArgs: string[] }

const runCodex = async (props: {
  root: string
  model: string
  effort?: string
  connection: AgentModelConnection
  prompt: string
  readOnly?: ReadOnlyAccess
  timeoutMs?: number
}): Promise<string> => {
  const child = spawn(props.connection.command, ['app-server', '--listen', 'stdio://'], {
    cwd: props.root,
    env: props.connection.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let sequence = 0
  let progress = ''
  let finished = false
  const pending = new Map<
    number,
    {
      resolve: (value: any) => void
      reject: (error: Error) => void
      timer: NodeJS.Timeout
    }
  >()
  let complete!: (message: string) => void
  let fail!: (error: Error) => void
  const finishedPromise = new Promise<string>((resolve, reject) => {
    complete = resolve
    fail = reject
  })
  const call = (method: string, params: unknown = {}): Promise<any> =>
    new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`Codex ${method} timed out.`))
      }, 30_000)
      pending.set(id, { resolve, reject, timer })
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`, (error) => {
        if (error) {
          clearTimeout(timer)
          pending.delete(id)
          reject(error)
        }
      })
    })
  const finish = (error?: Error): void => {
    if (finished) return
    finished = true
    pending.forEach((entry) => {
      clearTimeout(entry.timer)
      entry.reject(error ?? new Error('Codex finished.'))
    })
    pending.clear()
    if (error) fail(error)
    else complete(progress)
  }
  child.on('error', (error) => finish(error))
  child.on('exit', () => finish(new Error('Codex exited before answering.')))
  child.stderr.resume()
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message: {
      id?: number
      method?: string
      params?: any
      result?: any
      error?: { message?: string }
    }
    try {
      message = JSON.parse(line) as typeof message
    } catch {
      return
    }
    if (message.id !== undefined && !message.method) {
      const entry = pending.get(message.id)
      if (entry) {
        clearTimeout(entry.timer)
        pending.delete(message.id)
        if (message.error)
          entry.reject(new Error(message.error.message ?? 'Codex request failed.'))
        else entry.resolve(message.result)
      }
      return
    }
    if (message.id !== undefined && message.method) {
      child.stdin.write(
        `${JSON.stringify({ id: message.id, error: { code: -32601, message: 'This client cannot run tools.' } })}\n`,
      )
      return
    }
    if (message.method === 'item/agentMessage/delta')
      progress = (progress + String(message.params?.delta ?? '')).slice(-30_000)
    else if (message.method === 'turn/completed') {
      const items = Array.isArray(message.params?.turn?.items)
        ? message.params.turn.items
        : []
      const fallback = items
        .filter((item: any) => item?.type === 'agentMessage')
        .map((item: any) => item.text ?? '')
        .join('')
      if (!progress && fallback) progress = fallback
      finish()
    }
  })
  const timeout = setTimeout(
    () => finish(new Error('Codex took too long to answer.')),
    props.timeoutMs ?? 90_000,
  )
  try {
    await call('initialize', {
      clientInfo: { name: 'feature_manager', title: 'Agent Center', version: '1.0.0' },
      capabilities: {},
    })
    child.stdin.write(`${JSON.stringify({ method: 'initialized', params: {} })}\n`)
    const account = await call('account/read', { refreshToken: false })
    if (account?.requiresOpenaiAuth && !account.account)
      throw new Error(codexSignInRequiredMessage)
    const thread = await call('thread/start', {
      cwd: props.root,
      model: props.model,
      ...(props.readOnly
        ? { approvalPolicy: 'never', ...codexSandboxMode({ readOnly: true }) }
        : {}),
    })
    const threadId = thread?.thread?.id
    if (typeof threadId !== 'string' || !threadId)
      throw new Error('Codex did not return a thread.')
    await call('turn/start', {
      threadId,
      model: props.model,
      ...(props.effort ? { effort: props.effort } : {}),
      input: [{ type: 'text', text: props.prompt, text_elements: [] }],
    })
    return await finishedPromise
  } finally {
    clearTimeout(timeout)
    if (child.exitCode === null) child.kill()
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

const runDsh = async (props: {
  root: string
  model: string
  effort?: string
  connection: AgentModelConnection
  prompt: string
  readOnly?: ReadOnlyAccess
  timeoutMs?: number
}): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-model-prompt-'))
  const patch = join(directory, 'model.yml')
  const effortLine = props.effort
    ? `    reasoningEffort: ${JSON.stringify(props.effort)}\n`
    : ''
  await writeFile(
    patch,
    `- id: agent-default-model\n  name: "@deepseek-ai/dsh-agent-default-model"\n  config:\n    provider: deepseek-official\n    model: ${JSON.stringify(props.model)}\n${effortLine}`,
    { mode: 0o600 },
  )
  const child = spawn(
    props.connection.command,
    [
      '--profile',
      'headless',
      '--patch',
      patch,
      '--json',
      '--permission-mode',
      props.readOnly ? 'read-only' : 'workspace-write',
      '--approval-policy',
      'never',
      ...(props.readOnly?.addDirs ?? []).flatMap((directory) => ['--add-dir', directory]),
      '-',
    ],
    { cwd: props.root, env: props.connection.env, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  let text = ''
  let stderr = ''
  let done = false
  const finished = new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (!done) {
        done = true
        child.kill()
        reject(new Error('DeepSeek took too long to answer.'))
      }
    }, props.timeoutMs ?? 90_000)
    const complete = (error?: Error): void => {
      if (done) return
      done = true
      clearTimeout(timeout)
      if (error) reject(error)
      else resolve(text)
    }
    child.on('error', (error) => complete(error))
    child.on('close', (code) =>
      complete(new Error(stderr.trim() || `DeepSeek exited with code ${String(code)}.`)),
    )
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + String(chunk)).slice(-4000)
    })
    createInterface({ input: child.stdout }).on('line', (line) => {
      let event: {
        type?: string
        text?: string
        reason?: { kind?: string; error?: { message?: string } }
      }
      try {
        event = JSON.parse(line) as typeof event
      } catch {
        return
      }
      if (event.type === 'final') {
        if (event.reason?.kind === 'error')
          complete(new Error(event.reason.error?.message ?? 'DeepSeek failed.'))
        else if (event.reason?.kind && event.reason.kind !== 'completed')
          complete(new Error(`DeepSeek finished with ${event.reason.kind}.`))
        else {
          text = event.text ?? ''
          complete()
        }
      }
    })
  })
  try {
    child.stdin.write(`${props.prompt}\n`)
    child.stdin.end()
    return await finished
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * Sends one prompt to a configured model on any runtime and returns its reply,
 * without tools or a conversation. Used for short generated text such as
 * commit messages and conversation titles. `modelId` falls back to the
 * default model, and a model on a provider that was never connected falls
 * back to the connected default.
 */
export async function runModelPrompt(props: {
  root: string
  /** Where AI Providers settings live, when not the project root. */
  settingsRoot?: string
  modelId?: string
  effort?: string
  /** A function builds the prompt only after the model is known to be ready. */
  prompt: string | (() => Promise<string>)
  /** The error when no enabled model is configured. */
  missingModelMessage?: string
  /** Lets the model read code instead of answering from the prompt alone. */
  readOnly?: ReadOnlyAccess
  timeoutMs?: number
}): Promise<{ text: string }> {
  const { settings } = await readAgentModelSettings({
    root: props.settingsRoot ?? props.root,
  })
  const choice = connectedModelChoice({
    settings,
    modelId: props.modelId ?? settings.defaultModelId,
    effort: props.effort ?? '',
  })
  const model = settings.models.find(
    (candidate) => candidate.id === choice.modelId && candidate.enabled,
  )
  if (!model)
    throw new Error(
      props.missingModelMessage ?? 'Choose an enabled model in AI Providers settings.',
    )
  const readiness = agentModelRuntimeError({ model })
  if (readiness) throw new Error(readiness)
  const connection = createAgentModelConnection({ model })
  const effort = choice.effort || model.defaultEffort
  const prompt = typeof props.prompt === 'string' ? props.prompt : await props.prompt()
  const run = { root: props.root, model: model.model, connection, prompt }
  const limits = props.timeoutMs ? { timeoutMs: props.timeoutMs } : {}
  const access = props.readOnly ? { readOnly: props.readOnly } : {}
  if (model.runtime === 'codex')
    return {
      text: await runCodex({
        ...run,
        ...limits,
        ...access,
        ...(effort ? { effort } : {}),
      }),
    }
  if (model.runtime === 'claude')
    return {
      text: (
        await runClaudePrompt({
          ...run,
          ...limits,
          ...(props.readOnly ? { args: props.readOnly.claudeArgs } : {}),
          ...(effort ? { effort } : {}),
        })
      ).text,
    }
  if (model.runtime === 'antigravity')
    return { text: (await runAntigravityPrompt({ ...run, ...limits, effort })).text }
  return {
    text: await runDsh({ ...run, ...limits, ...access, ...(effort ? { effort } : {}) }),
  }
}
