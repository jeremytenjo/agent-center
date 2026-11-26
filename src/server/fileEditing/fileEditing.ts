import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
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
import { findProjectCompletions, findProjectDefinition } from './legacyTypeScriptSpawn'
import { run } from './fileEditingRun'
import { diagnoseTypeScriptFile } from './projectTypeScriptService/projectTypeScriptService'

const require = createRequire(import.meta.url)
const linter = join(dirname(require.resolve('oxlint/package.json')), 'bin/oxlint')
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

function lintDocument(props: {
  root: string
  target: string
  text: string
}): Promise<Diagnostic[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [linter, '--lsp'], {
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
    child.on('error', (error) => finish(error))
    child.on('close', () => finish(new Error('Linting stopped unexpectedly.')))
    child.stdin.on('error', () => {})
    child.stderr.resume()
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
                languageId: /\.[cm]?tsx?$/i.test(props.target)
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

export async function diagnoseProjectFile(props: {
  root: string
  path: string
  text: string
}) {
  const { target } = await resolveProjectFile({ root: props.root, path: props.path })
  await readProjectFile({ root: props.root, path: props.path })
  const diagnostics: Diagnostic[] = []
  const tasks: Promise<void>[] = []
  if (/\.[cm]?[jt]sx?$/i.test(props.path)) {
    tasks.push(
      diagnoseTypeScriptFile({
        root: props.root,
        path: props.path,
        text: props.text,
      }).then((result) => {
        diagnostics.push(...result)
      }),
    )
    tasks.push(
      lintDocument({ root: props.root, target, text: props.text }).then((result) => {
        diagnostics.push(...result)
      }),
    )
  }
  const results = await Promise.allSettled(tasks)
  return {
    diagnostics: diagnostics.map((diagnostic) => ({
      ...diagnostic,
      from: props.text.slice(0, diagnostic.from).replace(/\r\n/g, '\n').length,
      to: props.text.slice(0, diagnostic.to).replace(/\r\n/g, '\n').length,
    })),
    unavailable: results.some((result) => result.status === 'rejected'),
  }
}
