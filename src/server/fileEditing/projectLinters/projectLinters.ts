import type { LinterExecutable } from '../detectProjectLinter/detectProjectLinter'
import { run } from '../../../core/formatting/runProcess'
import { type Diagnostic, lineStarts } from '../fileEditingShared/fileEditingShared'

export async function lintWithEslint(props: {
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
    const endLine = item.endLine !== undefined ? Math.max(0, item.endLine - 1) : startLine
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

export async function lintWithBiome(props: {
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
