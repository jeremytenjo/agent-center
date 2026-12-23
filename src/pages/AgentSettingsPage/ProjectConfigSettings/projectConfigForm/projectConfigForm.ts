import type { ProjectConfigView } from '../../../../schemas/projectConfig.schema'

export type EnvRow = { key: string; value: string }

export type AgentWorktreesChoice = 'unset' | 'on' | 'off'

export type FormSnapshot = {
  npmScript: string
  command: string
  argsText: string
  port: string
  envFile: string
  envRows: EnvRow[]
  featuresPath: string
  agentWorktrees: AgentWorktreesChoice
  logoPath: string
}

export const snapshotFromView = (data: ProjectConfigView): FormSnapshot => {
  const preview = data.config.preview
  const configuredPort = preview.port
  const port =
    configuredPort !== null
      ? String(configuredPort)
      : preview.defaultPort !== null
        ? String(preview.defaultPort)
        : ''
  const worktrees = data.config.workspaces.agentWorktrees
  return {
    npmScript: preview.npmScript ?? preview.script ?? '',
    command: preview.command ?? '',
    argsText: (preview.args ?? []).join('\n'),
    port,
    envFile: preview.envFile ?? '',
    envRows: preview.envKeys.map((key) => ({ key, value: '' })),
    featuresPath: data.config.features.path,
    agentWorktrees: worktrees === null ? 'unset' : worktrees ? 'on' : 'off',
    logoPath: data.config.project.logoPath ?? '',
  }
}

const argsFromText = (text: string): string[] | null => {
  const args = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  return args.length > 0 ? args : null
}

export const envPatchFromRows = (
  rows: EnvRow[],
  baselineRows: EnvRow[],
): Record<string, string> | null => {
  const env: Record<string, string> = {}
  const baselineKeys = new Set(baselineRows.map((row) => row.key.trim()).filter(Boolean))
  for (const row of rows) {
    const key = row.key.trim()
    if (!key) continue
    const value = row.value.trim()
    if (value) env[key] = value
    else if (!baselineKeys.has(key)) continue
    else env[key] = ''
  }
  for (const row of baselineRows) {
    const key = row.key.trim()
    if (!key) continue
    if (!rows.some((entry) => entry.key.trim() === key)) env[key] = ''
  }
  return Object.keys(env).length > 0 ? env : null
}

export const envRowsDirty = (rows: EnvRow[], baselineRows: EnvRow[]): boolean =>
  rows.length !== baselineRows.length ||
  rows.some(
    (row, index) =>
      row.key !== baselineRows[index]?.key || row.value !== baselineRows[index]?.value,
  )

type ConfigSaveErrorSection =
  | 'preview'
  | 'project'
  | 'features'
  | 'workspaces'
  | 'general'

export const configSaveErrorSection = (message: string): ConfigSaveErrorSection => {
  const normalized = message.toLowerCase()
  if (
    normalized.includes('preview.') ||
    normalized.includes('preview ') ||
    normalized.includes('npm script') ||
    normalized.includes('runner')
  )
    return 'preview'
  if (normalized.includes('features.')) return 'features'
  if (normalized.includes('workspaces.')) return 'workspaces'
  if (
    normalized.includes('project.') ||
    normalized.includes('logo') ||
    normalized.includes('image path')
  )
    return 'project'
  return 'general'
}

export const previewRunnerFromForm = (props: {
  npmScript: string
  command: string
  argsText: string
}): {
  npmScript: string | null
  command: string | null
  args: string[] | null
  error: string | null
} => {
  const npmScript = props.npmScript.trim() || null
  const args = argsFromText(props.argsText)
  const commandRaw = props.command.trim() || null
  const command = args ? commandRaw : null
  if (npmScript && command)
    return {
      npmScript,
      command,
      args,
      error: 'Set only one of preview.npmScript or preview.command.',
    }
  if (args && !command)
    return {
      npmScript,
      command,
      args,
      error: 'Set preview.command and preview.args together.',
    }
  return { npmScript, command, args, error: null }
}

export const snapshotsEqual = (left: FormSnapshot, right: FormSnapshot): boolean => {
  if (
    left.npmScript !== right.npmScript ||
    left.command !== right.command ||
    left.argsText !== right.argsText ||
    left.port !== right.port ||
    left.envFile !== right.envFile ||
    left.featuresPath !== right.featuresPath ||
    left.agentWorktrees !== right.agentWorktrees ||
    left.logoPath !== right.logoPath
  )
    return false
  if (left.envRows.length !== right.envRows.length) return false
  return left.envRows.every(
    (row, index) =>
      row.key === right.envRows[index]!.key && row.value === right.envRows[index]!.value,
  )
}
