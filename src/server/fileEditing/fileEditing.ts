import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  readProjectFile,
  resolveProjectFile,
  saveProjectFile,
} from '../../core/repositories/projectFiles/projectFiles'

import {
  detectProjectFormatter,
  resolveFormatterExecutable,
  type ProjectFormatterChoice,
} from './detectProjectFormatter/detectProjectFormatter'
import {
  detectProjectLinter,
  resolveBundledOxlint,
  resolveLinterExecutable,
  type LinterExecutable,
  type ProjectLinterChoice,
} from './detectProjectLinter/detectProjectLinter'
import { run } from './fileEditingRun'
import { diagnoseTypeScriptFile } from './projectTypeScriptService/projectTypeScriptService'

type Diagnostic = {
  from: number
  to: number
  severity: 'error' | 'warning'
  message: string
  source: string
}

const supported =
  /\.(?:[cm]?[jt]sx?|jsonc?|json5|css|scss|less|html?|md|mdx|ya?ml|toml|graphql|vue|svelte|astro)$/i
const biomeSupported = /\.(?:[cm]?[jt]sx?|jsonc?|css|graphql|gql)$/i

function supportsFormatter(props: {
  formatter: ProjectFormatterChoice
  path: string
}): boolean {
  return props.formatter.name === 'biome'
    ? biomeSupported.test(props.path)
    : supported.test(props.path)
}

function formatterArguments(props: {
  formatter: ProjectFormatterChoice
  path: string
}): string[] {
  const config = props.formatter.configPath
  if (props.formatter.name === 'biome')
    return [
      'format',
      '--stdin-file-path',
      props.path,
      ...(config ? ['--config-path', config] : []),
    ]
  return ['--stdin-filepath', props.path, ...(config ? ['--config', config] : [])]
}

export async function formatAndSaveProjectFile(props: {
  root: string
  path: string
  text: string
  version: string
}) {
  await resolveProjectFile({ root: props.root, path: props.path })
  let text = props.text
  const { formatter } = detectProjectFormatter({ root: props.root })
  if (supportsFormatter({ formatter, path: props.path })) {
    const executable = resolveFormatterExecutable({
      root: props.root,
      name: formatter.name,
    })
    if (!executable)
      throw new Error(
        `Formatting is configured with ${formatter.name}, but its CLI is not installed in this project.`,
      )
    const result = await run({
      command: executable.kind === 'node' ? process.execPath : executable.executable,
      args:
        executable.kind === 'node'
          ? [
              executable.executable,
              ...formatterArguments({ formatter, path: props.path }),
            ]
          : formatterArguments({ formatter, path: props.path }),
      cwd: props.root,
      input: props.text,
    })
    if (result.code !== 0)
      throw new Error(
        `Formatting failed: ${result.stderr.trim() || `${formatter.name} could not format this file.`}`,
      )
    if (!result.stdout && props.text.length)
      throw new Error('Formatting produced no output.')
    text = result.stdout
    if (props.text.includes('\r\n')) text = text.replace(/\r?\n/g, '\r\n')
  }
  const result = await saveProjectFile({
    root: props.root,
    path: props.path,
    text,
    version: props.version,
  })
  return { ...result, text }
}

export {
  diagnoseTypeScriptFile,
  findProjectCodeActions,
  findProjectCompletions,
  findProjectDefinition,
  findProjectDocumentSymbols,
  findProjectHover,
  findProjectSignatureHelp,
  organizeProjectImports,
  type CodeAction,
  type DocumentSymbol,
  type ProjectCompletionOption,
} from './projectTypeScriptService/projectTypeScriptService'

export async function formatProjectFileText(props: {
  root: string
  path: string
  text: string
}): Promise<string> {
  await resolveProjectFile({ root: props.root, path: props.path })
  let text = props.text
  const { formatter } = detectProjectFormatter({ root: props.root })
  if (supportsFormatter({ formatter, path: props.path })) {
    const executable = resolveFormatterExecutable({
      root: props.root,
      name: formatter.name,
    })
    if (!executable)
      throw new Error(
        `Formatting is configured with ${formatter.name}, but its CLI is not installed in this project.`,
      )
    const result = await run({
      command: executable.kind === 'node' ? process.execPath : executable.executable,
      args:
        executable.kind === 'node'
          ? [
              executable.executable,
              ...formatterArguments({ formatter, path: props.path }),
            ]
          : formatterArguments({ formatter, path: props.path }),
      cwd: props.root,
      input: props.text,
    })
    if (result.code !== 0)
      throw new Error(
        `Formatting failed: ${result.stderr.trim() || `${formatter.name} could not format this file.`}`,
      )
    if (!result.stdout && props.text.length)
      throw new Error('Formatting produced no output.')
    text = result.stdout
    if (props.text.includes('\r\n')) text = text.replace(/\r?\n/g, '\r\n')
  }
  return text
}

function lineStarts(text: string): number[] {
  const lines = text.split('\n')
  const starts: number[] = []
  let offset = 0
  lines.forEach((line) => {
    starts.push(offset)
    offset += line.length + 1
  })
  return starts
}

function realPathOrSelf(value: string): string {
  try {
    return realpathSync(value)
  } catch {
    return resolve(value)
  }
}

function normalizeLspUriPath(uri: string): string {
  try {
    return realPathOrSelf(fileURLToPath(uri))
  } catch {
    return uri
  }
}

type OxlintLspMessage = {
  id?: number | string
  method?: string
  params?: {
    uri?: string
    items?: unknown[]
    diagnostics?: {
      range: {
        start: { line: number; character: number }
        end: { line: number; character: number }
      }
      severity?: number
      message: string
      code?: string | number
    }[]
  }
}

type OxlintLspSession = {
  key: string
  child: ChildProcessWithoutNullStreams
  ready: Promise<void>
  openVersions: Map<string, number>
  pending: Map<
    string,
    {
      text: string
      resolve: (diagnostics: Diagnostic[]) => void
      reject: (error: Error) => void
      timer: ReturnType<typeof setTimeout>
    }
  >
  queue: Promise<void>
  idleTimer: ReturnType<typeof setTimeout>
  closed: boolean
  send: (message: unknown) => void
  dispose: (reason?: Error) => void
}

const oxlintSessions = new Map<string, OxlintLspSession>()
const MAX_OXLINT_SESSIONS = 4
const OXLINT_IDLE_MS = 2 * 60_000
let oxlintExitHookInstalled = false

function installOxlintExitHook(): void {
  if (oxlintExitHookInstalled) return
  oxlintExitHookInstalled = true
  process.once('exit', () => {
    ;[...oxlintSessions.values()].forEach((session) => session.dispose())
  })
}

function getOrCreateOxlintSession(props: {
  root: string
  executable: LinterExecutable
}): OxlintLspSession {
  installOxlintExitHook()
  const realRoot = realPathOrSelf(props.root)
  const key = `${realRoot}::${props.executable.executable}`
  const existing = oxlintSessions.get(key)
  if (existing && !existing.closed) {
    clearTimeout(existing.idleTimer)
    existing.idleTimer = setTimeout(() => existing.dispose(), OXLINT_IDLE_MS).unref()
    return existing
  }
  if (oxlintSessions.size >= MAX_OXLINT_SESSIONS) {
    const oldestKey = oxlintSessions.keys().next().value
    if (oldestKey) oxlintSessions.get(oldestKey)?.dispose()
  }
  const command =
    props.executable.kind === 'node' ? process.execPath : props.executable.executable
  const args =
    props.executable.kind === 'node'
      ? [props.executable.executable, '--lsp']
      : ['--lsp']
  const child = spawn(command, args, {
    cwd: realRoot,
    stdio: 'pipe',
  })
  child.unref()
  ;(child.stdin as unknown as { unref?: () => void }).unref?.()
  ;(child.stdout as unknown as { unref?: () => void }).unref?.()
  ;(child.stderr as unknown as { unref?: () => void }).unref?.()
  let buffer = Buffer.alloc(0)
  let stderr = ''
  let resolveReady!: () => void
  let rejectReady!: (error: Error) => void
  const ready = new Promise<void>((res, rej) => {
    resolveReady = res
    rejectReady = rej
  })
  // Prevent unhandled rejection if startup fails before a caller awaits `ready`.
  ready.catch(() => {})
  let initialized = false

  const send = (message: unknown): void => {
    if (session.closed || child.stdin.destroyed) return
    const body = Buffer.from(JSON.stringify(message))
    child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`)
    child.stdin.write(body)
  }

  const session: OxlintLspSession = {
    key,
    child,
    ready,
    openVersions: new Map(),
    pending: new Map(),
    queue: Promise.resolve(),
    idleTimer: setTimeout(() => session.dispose(), OXLINT_IDLE_MS).unref(),
    closed: false,
    send,
    dispose: (reason) => {
      if (session.closed) return
      session.closed = true
      clearTimeout(session.idleTimer)
      oxlintSessions.delete(key)
      const error = reason ?? new Error(stderr.trim() || 'Linting stopped unexpectedly.')
      if (!initialized) rejectReady(error)
      session.pending.forEach((waiter) => {
        clearTimeout(waiter.timer)
        waiter.reject(error)
      })
      session.pending.clear()
      try {
        child.kill()
      } catch {
        /* Process already exited. */
      }
    },
  }

  const initTimer = setTimeout(() => {
    if (!initialized) session.dispose(new Error('Oxlint language server timed out during startup.'))
  }, 8000).unref()

  child.on('error', (error) => {
    clearTimeout(initTimer)
    session.dispose(error)
  })
  child.on('close', () => {
    clearTimeout(initTimer)
    session.dispose(new Error(stderr.trim() || 'Linting stopped unexpectedly.'))
  })
  child.stdin.on('error', () => {})
  child.stderr.on('data', (chunk: Buffer) => {
    if (stderr.length < 2000) stderr += chunk.toString('utf8')
  })
  child.stdout.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk])
    if (buffer.length > 5_000_000) {
      session.dispose(new Error('Lint response is too large.'))
      return
    }
    while (true) {
      const boundary = buffer.indexOf('\r\n\r\n')
      if (boundary < 0) return
      const match = /content-length:\s*(\d+)/i.exec(
        buffer.subarray(0, boundary).toString(),
      )
      if (!match) {
        session.dispose(new Error('Invalid lint response.'))
        return
      }
      const end = boundary + 4 + Number(match[1])
      if (buffer.length < end) return
      let message: OxlintLspMessage
      try {
        message = JSON.parse(
          buffer.subarray(boundary + 4, end).toString(),
        ) as OxlintLspMessage
      } catch {
        session.dispose(new Error('Invalid lint response.'))
        return
      }
      buffer = buffer.subarray(end)
      if (message.id === 1 && !message.method) {
        if (!initialized) {
          initialized = true
          clearTimeout(initTimer)
          send({ jsonrpc: '2.0', method: 'initialized', params: {} })
          resolveReady()
        }
      } else if (message.id !== undefined && message.method) {
        if (message.method === 'workspace/configuration') {
          const count = Array.isArray(message.params?.items)
            ? message.params.items.length
            : 1
          send({
            jsonrpc: '2.0',
            id: message.id,
            result: Array.from({ length: count }, () => ({})),
          })
        } else {
          send({ jsonrpc: '2.0', id: message.id, result: null })
        }
      } else if (
        message.method === 'textDocument/publishDiagnostics' &&
        typeof message.params?.uri === 'string'
      ) {
        const normalized = normalizeLspUriPath(message.params.uri)
        const waiter = session.pending.get(normalized)
        if (!waiter) continue
        session.pending.delete(normalized)
        clearTimeout(waiter.timer)
        const starts = lineStarts(waiter.text)
        const diagnostics = (message.params.diagnostics ?? [])
          .slice(0, 200)
          .map((diagnostic) => ({
            from:
              (starts[diagnostic.range.start.line] ?? 0) +
              diagnostic.range.start.character,
            to:
              (starts[diagnostic.range.end.line] ?? 0) + diagnostic.range.end.character,
            severity:
              diagnostic.severity === 1 ? ('error' as const) : ('warning' as const),
            message: diagnostic.message,
            source: diagnostic.code ? `oxlint: ${diagnostic.code}` : 'oxlint',
          }))
        waiter.resolve(diagnostics)
      }
    }
  })

  const rootUri = pathToFileURL(realRoot + '/').href
  send({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      processId: process.pid,
      rootUri,
      capabilities: {
        workspace: { workspaceFolders: true, configuration: true },
        textDocument: {
          publishDiagnostics: {},
        },
      },
      workspaceFolders: [{ uri: rootUri, name: basename(realRoot) || 'workspace' }],
    },
  })
  oxlintSessions.set(key, session)
  return session
}

async function runOxlintWithExecutable(props: {
  root: string
  target: string
  text: string
  executable: LinterExecutable
}): Promise<Diagnostic[]> {
  const session = getOrCreateOxlintSession({
    root: props.root,
    executable: props.executable,
  })
  await session.ready
  const realTarget = realPathOrSelf(props.target)
  const uri = pathToFileURL(realTarget).href
  const languageId = /\.tsx$/i.test(realTarget)
    ? 'typescriptreact'
    : /\.jsx$/i.test(realTarget)
      ? 'javascriptreact'
      : /\.[cm]?ts$/i.test(realTarget)
        ? 'typescript'
        : 'javascript'
  let result!: Promise<Diagnostic[]>
  const next = session.queue.then(() => {
    result = new Promise<Diagnostic[]>((resolveDiag, rejectDiag) => {
      if (session.closed) {
        rejectDiag(new Error('Linting stopped unexpectedly.'))
        return
      }
      const previous = session.pending.get(realTarget)
      if (previous) {
        clearTimeout(previous.timer)
        previous.resolve([])
      }
      const timer = setTimeout(() => {
        if (session.pending.get(realTarget)) {
          session.pending.delete(realTarget)
          // Ignored or clean files may not receive a fresh publishDiagnostics event.
          resolveDiag([])
        }
      }, 6000).unref()
      session.pending.set(realTarget, {
        text: props.text,
        resolve: resolveDiag,
        reject: rejectDiag,
        timer,
      })
      const currentVersion = session.openVersions.get(realTarget)
      if (currentVersion === undefined) {
        session.openVersions.set(realTarget, 1)
        session.send({
          jsonrpc: '2.0',
          method: 'textDocument/didOpen',
          params: {
            textDocument: {
              uri,
              languageId,
              version: 1,
              text: props.text,
            },
          },
        })
      } else {
        const nextVersion = currentVersion + 1
        session.openVersions.set(realTarget, nextVersion)
        session.send({
          jsonrpc: '2.0',
          method: 'textDocument/didChange',
          params: {
            textDocument: { uri, version: nextVersion },
            contentChanges: [{ text: props.text }],
          },
        })
      }
    })
    return result.then(
      () => undefined,
      () => undefined,
    )
  })
  session.queue = next
  await next
  return result
}

async function lintWithOxlint(props: {
  root: string
  target: string
  text: string
  executable: LinterExecutable
}): Promise<Diagnostic[]> {
  try {
    return await runOxlintWithExecutable(props)
  } catch (error) {
    const bundled = resolveBundledOxlint()
    if (bundled && bundled.executable !== props.executable.executable) {
      return runOxlintWithExecutable({
        ...props,
        executable: bundled,
      })
    }
    throw error
  }
}

async function lintWithEslint(props: {
  root: string
  target: string
  text: string
  executable: LinterExecutable
  configPath?: string
}): Promise<Diagnostic[]> {
  const cliArgs = [
    '--stdin',
    '--stdin-filename',
    props.target,
    '--format',
    'json',
    ...(props.configPath ? ['--config', props.configPath] : []),
  ]
  const result = await run({
    command:
      props.executable.kind === 'node' ? process.execPath : props.executable.executable,
    args:
      props.executable.kind === 'node'
        ? [props.executable.executable, ...cliArgs]
        : cliArgs,
    cwd: props.root,
    input: props.text,
  })
  if (result.code !== 0 && result.code !== 1)
    throw new Error(result.stderr.trim() || 'ESLint failed to lint this file.')
  const raw = result.stdout.trim()
  if (!raw) return []
  const parsed = JSON.parse(raw) as {
    messages?: {
      line?: number
      column?: number
      endLine?: number
      endColumn?: number
      severity?: number
      message: string
      ruleId?: string | null
    }[]
  }[]
  const starts = lineStarts(props.text)
  const messages = parsed[0]?.messages ?? []
  return messages.slice(0, 200).map((item) => {
    const startLine = Math.max(0, (item.line ?? 1) - 1)
    const startCol = Math.max(0, (item.column ?? 1) - 1)
    const from = (starts[startLine] ?? 0) + startCol
    const endLine =
      item.endLine !== undefined ? Math.max(0, item.endLine - 1) : startLine
    const endCol =
      item.endColumn !== undefined ? Math.max(0, item.endColumn - 1) : startCol + 1
    const to = Math.max(from, (starts[endLine] ?? 0) + endCol)
    return {
      from,
      to,
      severity: item.severity === 2 ? ('error' as const) : ('warning' as const),
      message: item.message,
      source: item.ruleId ? `eslint: ${item.ruleId}` : 'eslint',
    }
  })
}

async function lintWithBiome(props: {
  root: string
  path: string
  text: string
  executable: LinterExecutable
  configPath?: string
}): Promise<Diagnostic[]> {
  const cliArgs = [
    'lint',
    '--stdin-file-path',
    props.path,
    '--reporter',
    'json',
    ...(props.configPath ? ['--config-path', props.configPath] : []),
  ]
  const result = await run({
    command:
      props.executable.kind === 'node' ? process.execPath : props.executable.executable,
    args:
      props.executable.kind === 'node'
        ? [props.executable.executable, ...cliArgs]
        : cliArgs,
    cwd: props.root,
    input: props.text,
  })
  if (result.code !== 0 && result.code !== 1)
    throw new Error(result.stderr.trim() || 'Biome failed to lint this file.')
  const raw = result.stdout.trim()
  if (!raw) return []
  const parsed = JSON.parse(raw) as {
    diagnostics?: {
      category?: string
      severity?: string
      description?: string
      message?: { content?: string }[]
      location?: { span?: [number, number] | null }
    }[]
  }
  return (parsed.diagnostics ?? []).slice(0, 200).map((item) => {
    const span = item.location?.span
    const from = span ? Math.max(0, span[0]) : 0
    const to = span ? Math.max(from, span[1]) : from
    const message =
      item.description ||
      (item.message ?? []).map((part) => part.content ?? '').join('') ||
      'Lint issue'
    return {
      from,
      to,
      severity: item.severity === 'error' ? ('error' as const) : ('warning' as const),
      message,
      source: item.category ? `biome: ${item.category}` : 'biome',
    }
  })
}

async function lintProjectDocument(props: {
  root: string
  path: string
  target: string
  text: string
  linter: ProjectLinterChoice
}): Promise<Diagnostic[]> {
  const executable = resolveLinterExecutable({
    root: props.root,
    name: props.linter.name,
  })
  if (!executable)
    throw new Error(
      `Linting is configured with ${props.linter.name}, but its CLI is not installed in this project.`,
    )
  if (props.linter.name === 'eslint')
    return lintWithEslint({
      root: props.root,
      target: props.target,
      text: props.text,
      executable,
      configPath: props.linter.configPath,
    })
  if (props.linter.name === 'biome')
    return lintWithBiome({
      root: props.root,
      path: props.path,
      text: props.text,
      executable,
      configPath: props.linter.configPath,
    })
  return lintWithOxlint({
    root: props.root,
    target: props.target,
    text: props.text,
    executable,
  })
}

export async function diagnoseProjectFile(props: {
  root: string
  path: string
  text: string
}) {
  const { target } = await resolveProjectFile({ root: props.root, path: props.path })
  await readProjectFile({ root: props.root, path: props.path })
  const diagnostics: Diagnostic[] = []
  const tasks: { name: string; optional?: boolean; promise: Promise<void> }[] = []
  if (/\.[cm]?[jt]sx?$/i.test(props.path)) {
    tasks.push({
      name: 'TypeScript',
      promise: diagnoseTypeScriptFile({
        root: props.root,
        path: props.path,
        text: props.text,
      }).then((result) => {
        diagnostics.push(...result)
      }),
    })
    const { linter } = detectProjectLinter({ root: props.root, target })
    tasks.push({
      name: linter.name,
      optional: linter.source === 'fallback',
      promise: lintProjectDocument({
        root: props.root,
        path: props.path,
        target,
        text: props.text,
        linter,
      }).then((result) => {
        diagnostics.push(...result)
      }),
    })
  }
  const results = await Promise.allSettled(tasks.map((task) => task.promise))
  const unavailableSources = tasks
    .filter(
      (task, index) => !task.optional && results[index]?.status === 'rejected',
    )
    .map((task) => task.name)
  return {
    diagnostics: diagnostics.map((diagnostic) => ({
      ...diagnostic,
      from: props.text.slice(0, diagnostic.from).replace(/\r\n/g, '\n').length,
      to: props.text.slice(0, diagnostic.to).replace(/\r\n/g, '\n').length,
    })),
    unavailable: unavailableSources.length > 0,
    unavailableSources,
  }
}
