import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import {
  type LinterExecutable,
  resolveBundledOxlint,
} from '../detectProjectLinter/detectProjectLinter'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { basename } from 'node:path'
import {
  type Diagnostic,
  realPathOrSelf,
  lineStarts,
} from '../fileEditingShared/fileEditingShared'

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

export type OxlintLspSession = {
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
    props.executable.kind === 'node' ? [props.executable.executable, '--lsp'] : ['--lsp']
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
    if (!initialized)
      session.dispose(new Error('Oxlint language server timed out during startup.'))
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
            to: (starts[diagnostic.range.end.line] ?? 0) + diagnostic.range.end.character,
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

export async function lintWithOxlint(props: {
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

export function normalizeLspUriPath(uri: string): string {
  try {
    return realPathOrSelf(fileURLToPath(uri))
  } catch {
    return uri
  }
}

export const oxlintSessions = new Map<string, OxlintLspSession>()

export const MAX_OXLINT_SESSIONS = 4

export const OXLINT_IDLE_MS = 2 * 60_000

export function installOxlintExitHook(): void {
  if (oxlintExitHookInstalled) return
  oxlintExitHookInstalled = true
  process.once('exit', () => {
    ;[...oxlintSessions.values()].forEach((session) => session.dispose())
  })
}

export let oxlintExitHookInstalled = false
