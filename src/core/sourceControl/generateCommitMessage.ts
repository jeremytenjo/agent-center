import {
  claudeSignInRequiredMessage,
  codexSignInRequiredMessage,
} from '../../lib/projectSetup/providerSetupSteps'
import { isClaudeSignInFailure } from '../agents/claudeAccounts/claudeAccounts'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import {
  agentModelRuntimeError,
  connectedModelChoice,
  createAgentModelConnection,
  readAgentModelSettings,
  type AgentModelConnection,
} from '../agents/agentModelSettings/agentModelSettings'

import { getSourceControlStatus, readSourceControlDiff } from './sourceControl'

const promptFor = async (props: { root: string }): Promise<string> => {
  const status = await getSourceControlStatus({ root: props.root })
  if (!status.isRepo) throw new Error('This folder is not a Git repository.')
  if (status.changedFiles === 0) throw new Error('There are no changes to describe.')
  const chunks: string[] = []
  let remaining = 36_000
  for (const file of status.files.slice(0, 20)) {
    if (remaining <= 0) break
    const result = await readSourceControlDiff({
      root: props.root,
      path: file.path,
    }).catch(() => null)
    if (!result) continue
    const chunk = `### ${file.path}\n${result.diff}`.slice(0, remaining)
    chunks.push(chunk)
    remaining -= chunk.length
  }
  return [
    'Write a git commit message for the current working tree.',
    'Return exactly one Conventional Commits subject line, max 72 characters, imperative mood.',
    'Do not include a body, quotes, markdown, or explanation.',
    `Branch: ${status.branch}`,
    `Changed files: ${status.files.map((file) => file.path).join(', ')}`,
    '',
    'Diff:',
    chunks.join('\n\n'),
  ].join('\n')
}

const cleanMessage = (text: string): string => {
  const first =
    text
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) ?? ''
  const cleaned = first
    .replace(/^```.*$/g, '')
    .replace(/^```$/g, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^commit message:\s*/i, '')
    .replace(/^[-*]\s*/, '')
    .trim()
  if (!cleaned) throw new Error('The model returned an empty commit message.')
  return cleaned.slice(0, 200)
}

const runCodex = async (props: {
  root: string
  model: string
  effort?: string
  connection: AgentModelConnection
  prompt: string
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
  child.on('exit', () =>
    finish(new Error('Codex exited before returning a commit message.')),
  )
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
        message.error
          ? entry.reject(new Error(message.error.message ?? 'Codex request failed.'))
          : entry.resolve(message.result)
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
    () => finish(new Error('Codex took too long to generate a commit message.')),
    90_000,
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
    const thread = await call('thread/start', { cwd: props.root, model: props.model })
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
}): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-commit-message-'))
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
      'workspace-write',
      '--approval-policy',
      'never',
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
        reject(new Error('DeepSeek took too long to generate a commit message.'))
      }
    }, 90_000)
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

/** One headless Claude Code turn with a single JSON result. */
const runClaude = async (props: {
  root: string
  model: string
  effort?: string
  connection: AgentModelConnection
  prompt: string
}): Promise<string> => {
  const child = spawn(
    props.connection.command,
    [
      '-p',
      '--output-format',
      'json',
      '--model',
      props.model,
      ...(props.effort ? ['--effort', props.effort] : []),
    ],
    { cwd: props.root, env: props.connection.env, stdio: 'pipe' },
  )
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk: Buffer) => {
    stdout += String(chunk)
  })
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + String(chunk)).slice(-4000)
  })
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Claude took too long to generate a commit message.'))
    }, 90_000)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (exitCode) => {
      clearTimeout(timer)
      resolve(exitCode)
    })
    child.stdin.write(`${props.prompt}\n`)
    child.stdin.end()
  })
  let parsed: { result?: unknown; is_error?: boolean } = {}
  try {
    parsed = JSON.parse(stdout) as typeof parsed
  } catch {
    // Fall through to the exit status and stderr below.
  }
  const result = typeof parsed.result === 'string' ? parsed.result : ''
  if (parsed.is_error || code !== 0 || !result.trim()) {
    const failure =
      result || stderr.trim() || `Claude Code exited with code ${String(code)}.`
    throw new Error(
      isClaudeSignInFailure(failure) ? claudeSignInRequiredMessage : failure,
    )
  }
  return result
}

export async function generateSourceControlMessage(props: {
  root: string
  settingsRoot?: string
}): Promise<{ message: string }> {
  const { settings } = await readAgentModelSettings({
    root: props.settingsRoot ?? props.root,
  })
  // A commit model on a provider that was never connected uses the connected default.
  const choice = connectedModelChoice({
    settings,
    modelId: settings.commitMessageModelId ?? settings.defaultModelId,
    effort: settings.commitMessageEffort ?? '',
  })
  const model = settings.models.find(
    (candidate) => candidate.id === choice.modelId && candidate.enabled,
  )
  if (!model)
    throw new Error('Choose an enabled commit message model in AI Providers settings.')
  const readiness = agentModelRuntimeError({ model })
  if (readiness) throw new Error(readiness)
  const connection = createAgentModelConnection({ model })
  const effort = choice.effort || model.defaultEffort
  const prompt = await promptFor({ root: props.root })
  const text =
    model.runtime === 'codex'
      ? await runCodex({
          root: props.root,
          model: model.model,
          ...(effort ? { effort } : {}),
          connection,
          prompt,
        })
      : model.runtime === 'claude'
        ? await runClaude({
            root: props.root,
            model: model.model,
            ...(effort ? { effort } : {}),
            connection,
            prompt,
          })
        : await runDsh({
            root: props.root,
            model: model.model,
            ...(effort ? { effort } : {}),
            connection,
            prompt,
          })
  return { message: cleanMessage(text) }
}
