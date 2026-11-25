import { realpathSync } from 'node:fs'
import { readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

import {
  projectConfigSchema,
  projectConfigViewSchema,
  type ProjectConfig,
  type ProjectConfigDiagnostic,
  type ProjectConfigView,
} from '../../../schemas/projectConfig.schema'
import { StaticModuleLoader } from '../../loading/staticModuleLoader/staticModuleLoader'

const CONFIG_FILE_NAME = 'agent-center.config.ts'
const CACHE_FOR_MS = 1000

const EXCLUDED_DIRECTORIES = new Set([
  '.git',
  '.feature-manager',
  '.next',
  '.turbo',
  '.cache',
  '.expo',
  '.gradle',
  'Pods',
  'build',
  'coverage',
  'dist',
  'dist-embed',
  'node_modules',
  'release',
])

export type ProjectConfigFile = {
  absolutePath: string
  relativePath: string
}

export type ProjectConfigResult = {
  config: ProjectConfig
  source: 'config' | 'default'
  file: string | null
  diagnostics: ProjectConfigDiagnostic[]
  warnings: string[]
}

type Discovery = {
  files: ProjectConfigFile[]
  diagnostics: ProjectConfigDiagnostic[]
}

const discoveryCache = new Map<
  string,
  { at: number; files: ProjectConfigFile[]; diagnostics: ProjectConfigDiagnostic[] }
>()

const toPosix = (path: string): string => path.split(sep).join('/')

const cacheKey = (root: string): string => {
  try {
    return realpathSync(root)
  } catch {
    return resolve(root)
  }
}

const projectRelative = (props: { root: string; path: string }): string => {
  const path = relative(props.root, props.path)
  return path && !path.startsWith('..') && !isAbsolute(path)
    ? toPosix(path)
    : toPosix(props.path)
}

const configError = (props: { message: string }): ProjectConfigDiagnostic => ({
  code: 'FM105',
  message: props.message,
  file: CONFIG_FILE_NAME,
})

/**
 * Find every agent-center.config.ts inside the project. The file can live at
 * any depth, including a vendored integration directory. Heavy and generated
 * directories are skipped, symlinks are never followed, and a bounded search
 * counts traversable directories and config candidates rather than unrelated files.
 */
export async function findProjectConfigFiles(props: {
  root: string
  maxDepth?: number
  maxEntries?: number
}): Promise<Discovery> {
  const root = await realpath(props.root).catch(() => resolve(props.root))
  const maxDepth = props.maxDepth ?? 10
  const maxEntries = props.maxEntries ?? 50_000
  const files: ProjectConfigFile[] = []
  const diagnostics: ProjectConfigDiagnostic[] = []
  let inspected = 0
  let limitReached = false
  const queue: { directory: string; depth: number }[] = [{ directory: root, depth: 0 }]
  let index = 0

  while (index < queue.length) {
    const current = queue[index]!
    index += 1
    if (current.depth > maxDepth) continue
    let entries
    try {
      entries = await readdir(current.directory, { withFileTypes: true })
    } catch {
      continue
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const absolutePath = resolve(current.directory, entry.name)
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRECTORIES.has(entry.name)) continue
        if (inspected >= maxEntries) {
          limitReached = true
          break
        }
        inspected += 1
        queue.push({ directory: absolutePath, depth: current.depth + 1 })
        continue
      }
      if (!entry.isFile() || entry.name !== CONFIG_FILE_NAME) continue
      if (inspected >= maxEntries) {
        limitReached = true
        break
      }
      inspected += 1
      const real = await realpath(absolutePath).catch(() => null)
      if (!real) continue
      files.push({
        absolutePath: real,
        relativePath: projectRelative({ root, path: real }),
      })
    }
    if (limitReached) break
  }

  if (limitReached)
    diagnostics.push(
      configError({
        message: `Stopped looking for ${CONFIG_FILE_NAME} after ${maxEntries} directories and config files. Run Agent Center from the project root or remove generated folders from the search.`,
      }),
    )

  return {
    files: files.sort((left, right) =>
      left.relativePath.localeCompare(right.relativePath),
    ),
    diagnostics,
  }
}

function diagnosticsForSchema(props: {
  file: string
  issues: { path: PropertyKey[]; message: string }[]
}): ProjectConfigDiagnostic[] {
  return props.issues.map((issue) => {
    const path = issue.path.map((segment) => String(segment)).join('.')
    return {
      code: 'FM105',
      message: path ? `${path}: ${issue.message}` : issue.message,
      file: props.file,
    }
  })
}

function legacyWarnings(props: { root: string }): Promise<string[]> {
  const candidates = [
    '.agent-center.json',
    '.agent-center.local.json',
    '.feature-manager/workspace-settings.json',
  ]
  return Promise.all(
    candidates.map(async (candidate) => {
      const info = await stat(resolve(props.root, candidate)).catch(() => null)
      return info?.isFile()
        ? `${candidate} is no longer read. Move its settings to ${CONFIG_FILE_NAME}.`
        : null
    }),
  ).then((warnings) => warnings.filter((warning): warning is string => Boolean(warning)))
}

async function readConfigFile(props: { root: string; file: ProjectConfigFile }): Promise<{
  config: ProjectConfig
  diagnostics: ProjectConfigDiagnostic[]
}> {
  const loader = new StaticModuleLoader({
    allowedRoot: props.root,
    label: 'project config',
  })
  const loaded = await loader.loadEntry({ entryPath: props.file.absolutePath })
  const diagnostics: ProjectConfigDiagnostic[] = loaded.diagnostics.map((diagnostic) => ({
    code: diagnostic.code,
    message: diagnostic.message,
    file: projectRelative({ root: props.root, path: diagnostic.file }),
    ...(diagnostic.line ? { line: diagnostic.line } : {}),
  }))
  if (loaded.exports.default === undefined) {
    diagnostics.push({
      code: 'FM103',
      message: `${props.file.relativePath} must have a default export.`,
      file: props.file.relativePath,
    })
    return { config: {}, diagnostics }
  }
  const parsed = projectConfigSchema.safeParse(loaded.exports.default)
  if (!parsed.success) {
    diagnostics.push(
      ...diagnosticsForSchema({
        file: props.file.relativePath,
        issues: parsed.error.issues,
      }),
    )
    return { config: {}, diagnostics }
  }
  return { config: parsed.data, diagnostics }
}

/**
 * Read the project's single declarative config. Discovery is cached briefly so
 * repeated reads during one request do not rescan the tree; the parsed file is
 * always read fresh. `refresh` clears the cached discovery for this root.
 */
export async function readProjectConfig(props: {
  root: string
  refresh?: boolean
}): Promise<ProjectConfigResult> {
  const root = await realpath(props.root).catch(() => resolve(props.root))
  const key = cacheKey(root)
  const cached = discoveryCache.get(key)
  let discovery: Discovery
  if (!props.refresh && cached && Date.now() - cached.at < CACHE_FOR_MS) {
    discovery = { files: cached.files, diagnostics: cached.diagnostics }
  } else {
    discovery = await findProjectConfigFiles({ root })
    discoveryCache.set(key, {
      at: Date.now(),
      files: discovery.files,
      diagnostics: discovery.diagnostics,
    })
  }
  const warnings = await legacyWarnings({ root })

  if (discovery.diagnostics.length > 0)
    return {
      config: {},
      source: 'default',
      file: null,
      diagnostics: discovery.diagnostics,
      warnings,
    }
  if (discovery.files.length === 0)
    return { config: {}, source: 'default', file: null, diagnostics: [], warnings }
  if (discovery.files.length > 1)
    return {
      config: {},
      source: 'default',
      file: null,
      diagnostics: [
        {
          code: 'FM105',
          message: `Found more than one ${CONFIG_FILE_NAME}. Keep exactly one: ${discovery.files
            .map((file) => file.relativePath)
            .join(', ')}.`,
          file: CONFIG_FILE_NAME,
        },
      ],
      warnings,
    }

  const file = discovery.files[0]!
  const read = await readConfigFile({ root, file })
  return {
    config: read.config,
    source: 'config',
    file: file.relativePath,
    diagnostics: read.diagnostics,
    warnings,
  }
}

export type ProjectConfigPatch = {
  preview?: { npmScript?: string | null }
  features?: { path?: string | null }
}

const quote = (value: string): string => JSON.stringify(value)

const serializeProjectConfig = (config: ProjectConfig): string => {
  const lines = [
    "import { defineAgentCenterConfig } from '@feature-manager/schemas/define'",
    '',
    'export default defineAgentCenterConfig({',
  ]
  const preview = config.preview
  if (preview && Object.keys(preview).length > 0) {
    lines.push('  preview: {')
    if (preview.script) lines.push(`    script: ${quote(preview.script)},`)
    if (preview.npmScript) lines.push(`    npmScript: ${quote(preview.npmScript)},`)
    if (preview.command) lines.push(`    command: ${quote(preview.command)},`)
    if (preview.args) lines.push(`    args: ${JSON.stringify(preview.args)},`)
    if (preview.envFile) lines.push(`    envFile: ${quote(preview.envFile)},`)
    if (preview.env && Object.keys(preview.env).length > 0)
      lines.push(`    env: ${JSON.stringify(preview.env)},`)
    lines.push('  },')
  }
  if (config.features?.path) {
    lines.push('  features: {')
    lines.push(`    path: ${quote(config.features.path)},`)
    lines.push('  },')
  }
  if (config.workspaces?.agentWorktrees !== undefined) {
    lines.push('  workspaces: {')
    lines.push(`    agentWorktrees: ${config.workspaces.agentWorktrees},`)
    lines.push('  },')
  }
  lines.push('})', '')
  return lines.join('\n')
}

/**
 * Update the authored config through the two editable sections. Other preview
 * fields and workspaces are preserved; setting npmScript replaces the other
 * preview command forms because the schema allows only one.
 */
export async function updateProjectConfig(props: {
  root: string
  patch: ProjectConfigPatch
}): Promise<{ file: string; config: ProjectConfig }> {
  const result = await readProjectConfig({ root: props.root, refresh: true })
  if (result.diagnostics.length > 0)
    throw new Error(
      'Fix the agent-center.config.ts errors before saving project configuration.',
    )
  const next: ProjectConfig = { ...result.config }
  if (props.patch.preview) {
    const preview = { ...result.config.preview }
    if ('npmScript' in props.patch.preview) {
      const value = props.patch.preview.npmScript?.trim()
      if (value) {
        preview.npmScript = value
        delete preview.script
        delete preview.command
        delete preview.args
      } else {
        delete preview.npmScript
      }
    }
    if (Object.keys(preview).length > 0) next.preview = preview
    else delete next.preview
  }
  if (props.patch.features) {
    const features = { ...result.config.features }
    if ('path' in props.patch.features) {
      const value = props.patch.features.path?.trim()
      if (value) features.path = value
      else delete features.path
    }
    if (Object.keys(features).length > 0) next.features = features
    else delete next.features
  }
  const file = result.file ?? CONFIG_FILE_NAME
  await writeFile(resolve(props.root, file), serializeProjectConfig(next), 'utf8')
  clearProjectConfigCache({ root: props.root })
  return { file, config: next }
}

export function clearProjectConfigCache(props: { root?: string } = {}): void {
  if (props.root) {
    discoveryCache.delete(cacheKey(props.root))
    return
  }
  discoveryCache.clear()
}

export function toProjectConfigView(props: {
  root: string
  result: ProjectConfigResult
  featuresPath: string
  featuresExists: boolean
  diagnostics?: ProjectConfigDiagnostic[]
}): ProjectConfigView {
  const preview = props.result.config.preview
  const view: ProjectConfigView = {
    config: {
      preview: {
        command: preview?.command ?? null,
        args: preview?.args ?? null,
        script: preview?.script ?? null,
        npmScript: preview?.npmScript ?? null,
        envFile: preview?.envFile ?? null,
        envKeys: Object.keys(preview?.env ?? {}).sort(),
      },
      features: {
        path: props.featuresPath,
        fullPath: join(props.root, props.featuresPath),
        exists: props.featuresExists,
      },
      workspaces: {
        agentWorktrees: props.result.config.workspaces?.agentWorktrees ?? null,
      },
    },
    source: props.result.source,
    file: props.result.file,
    configFile: props.result.file ? join(props.root, props.result.file) : null,
    diagnostics: [...props.result.diagnostics, ...(props.diagnostics ?? [])],
    warnings: props.result.warnings,
  }
  return projectConfigViewSchema.parse(view)
}
