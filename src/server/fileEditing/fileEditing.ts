import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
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
  resolveLinterExecutable,
  type LinterExecutable,
  type ProjectLinterChoice,
} from './detectProjectLinter/detectProjectLinter'
import { findProjectCompletions, findProjectDefinition } from './legacyTypeScriptSpawn'
import { run } from './fileEditingRun'
import { diagnoseTypeScriptFile } from './projectTypeScriptService/projectTypeScriptService'

type Diagnostic = {
  from: number
  to: number
  severity: 'error' | 'warning'
  message: string
  source: string
}
export { findProjectCompletions, findProjectDefinition }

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
  findProjectDocumentSymbols,
  findProjectHover,
  findProjectSignatureHelp,
  organizeProjectImports,
  type CodeAction,
  type DocumentSymbol,
} from './projectTypeScriptService/projectTypeScriptService'
export type { ProjectCompletionOption } from './legacyTypeScriptSpawn'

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

function lintWithOxlint(props: {
  root: string
  target: string
  text: string
  executable: LinterExecutable
}): Promise<Diagnostic[]> {
  return new Promise((resolve, reject) => {
    const command =
      props.executable.kind === 'node' ? process.execPath : props.executable.executable
    const args =
      props.executable.kind === 'node'
        ? [props.executable.executable, '--lsp']
        : ['--lsp']
    const child = spawn(command, args, {
      cwd: props.root,
      stdio: 'pipe',
    })
    const uri = pathToFileURL(props.target).href
    let buffer = Buffer.alloc(0)
    let finished = false
    const timer = setTimeout(() => finish(new Error('Linting timed out.')), 10000)
    const finish = (error?: Error, diagnostics: Diagnostic[] = []): void => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      child.kill()
      if (error) reject(error)
      else resolve(diagnostics)
    }
    const send = (message: unknown): void => {
      const body = Buffer.from(JSON.stringify(message))
      child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`)
      child.stdin.write(body)
    }
    let stderr = ''
    child.on('error', (error) => finish(error))
    child.on('close', () =>
      finish(new Error(stderr.trim() || 'Linting stopped unexpectedly.')),
    )
    child.stdin.on('error', () => {})
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 1000) stderr += chunk.toString('utf8')
    })
    child.stdout.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      if (buffer.length > 3_000_000) {
        finish(new Error('Lint response is too large.'))
        return
      }
      while (true) {
        const boundary = buffer.indexOf('\r\n\r\n')
        if (boundary < 0) return
        const match = /content-length:\s*(\d+)/i.exec(
          buffer.subarray(0, boundary).toString(),
        )
        if (!match) {
          finish(new Error('Invalid lint response.'))
          return
        }
        const end = boundary + 4 + Number(match[1])
        if (buffer.length < end) return
        let message: {
          id?: number
          method?: string
          params?: {
            uri?: string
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
        try {
          message = JSON.parse(
            buffer.subarray(boundary + 4, end).toString(),
          ) as typeof message
        } catch {
          finish(new Error('Invalid lint response.'))
          return
        }
        buffer = buffer.subarray(end)
        if (message.id === 1) {
          send({ jsonrpc: '2.0', method: 'initialized', params: {} })
          send({
            jsonrpc: '2.0',
            method: 'textDocument/didOpen',
            params: {
              textDocument: {
                uri,
                languageId: /\.tsx$/i.test(props.target)
                  ? 'typescriptreact'
                  : /\.jsx$/i.test(props.target)
                    ? 'javascriptreact'
                    : /\.[cm]?ts$/i.test(props.target)
                      ? 'typescript'
                      : 'javascript',
                version: 1,
                text: props.text,
              },
            },
          })
        } else if (
          message.method === 'textDocument/publishDiagnostics' &&
          message.params?.uri === uri
        ) {
          const lines = props.text.split('\n')
          const starts: number[] = []
          let offset = 0
          lines.forEach((line) => {
            starts.push(offset)
            offset += line.length + 1
          })
          const result = (message.params.diagnostics ?? [])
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
          finish(undefined, result)
          return
        }
      }
    })
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        processId: process.pid,
        rootUri: pathToFileURL(props.root + '/').href,
        capabilities: {},
        workspaceFolders: null,
      },
    })
  })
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
