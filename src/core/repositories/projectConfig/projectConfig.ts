import { realpathSync } from 'node:fs'
import { readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

import {
  projectConfigSchema,
  projectConfigViewSchema,
  type ProjectConfig,
  type ProjectConfigDiagnostic,
  type ProjectConfigPatch,
  type ProjectConfigView,
} from '../../../schemas/projectConfig.schema'
import { StaticModuleLoader } from '../../loading/staticModuleLoader/staticModuleLoader'
import { assertProjectLogoReadable } from './projectLogoPath'
import { formatProjectSourceOrKeep } from '../../formatting/formatProjectSource'
import { editProjectConfigSource } from './projectConfigSourceEdit'

const CONFIG_FILE_NAME = 'agent-center.config.ts'
const CACHE_FOR_MS = 1000

const EXCLUDED_DIRECTORIES = new Set([
  '.git',
  '.agent-center',
  '.next',
  '.turbo',
  '.cache',
  '.expo',
  '.gradle',
  'Pods',
  'build',
  'coverage',
  'dist',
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
  { at: number | null; result: Promise<Discovery> }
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
  code: 'AC105',
  message: props.message,
  file: CONFIG_FILE_NAME,
})

/**
 * A nested linked git worktree (for example `.claude/worktrees/<name>` or an
 * agent worktree) is another checkout of the same project, not part of it. Its
 * `.git` is a file pointing into `<git-dir>/worktrees/<name>`.
 */
async function isLinkedWorktree(props: {
  directory: string
  entries: { name: string; isFile: () => boolean }[]
}): Promise<boolean> {
  const dotGit = props.entries.find((entry) => entry.name === '.git')
  if (!dotGit?.isFile()) return false
  const content = await readFile(join(props.directory, '.git'), 'utf8').catch(() => '')
  return /^gitdir:.*[\\/]worktrees[\\/][^\\/]+\s*$/m.test(content)
}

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
    if (
      current.depth > 0 &&
      (await isLinkedWorktree({ directory: current.directory, entries }))
    )
      continue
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
      code: 'AC105',
      message: path ? `${path}: ${issue.message}` : issue.message,
      file: props.file,
    }
  })
}

function legacyWarnings(props: { root: string }): Promise<string[]> {
  const candidates = [
    '.agent-center.json',
    '.agent-center.local.json',
    '.agent-center/workspace-settings.json',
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
      code: 'AC103',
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
  return {
    config: parsed.data,
    diagnostics: diagnostics.filter(
      (diagnostic) => diagnostic.file === props.file.relativePath,
    ),
  }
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
  if (
    !props.refresh &&
    cached &&
    (cached.at === null || Date.now() - cached.at < CACHE_FOR_MS)
  ) {
    discovery = await cached.result
  } else {
    const entry = { at: null as number | null, result: findProjectConfigFiles({ root }) }
    discoveryCache.set(key, entry)
    try {
      discovery = await entry.result
      entry.at = Date.now()
    } catch (error) {
      if (discoveryCache.get(key) === entry) discoveryCache.delete(key)
      throw error
    }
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
          code: 'AC105',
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

export type { ProjectConfigPatch }

const quote = (value: string): string => JSON.stringify(value)

function applyProjectConfigPatch(props: {
  base: ProjectConfig
  patch: ProjectConfigPatch
}): ProjectConfig {
  const next: ProjectConfig = { ...props.base }

  if (props.patch.preview) {
    const preview = { ...(props.base.preview ?? {}) }
    const patch = props.patch.preview

    if ('npmScript' in patch) {
      const value = patch.npmScript?.trim()
      if (value) {
        preview.npmScript = value
        delete preview.script
        delete preview.command
        delete preview.args
      } else {
        delete preview.npmScript
      }
    }
    if ('command' in patch) {
      const value = patch.command?.trim()
      if (value) {
        preview.command = value
        delete preview.npmScript
        delete preview.script
      } else {
        delete preview.command
      }
    }
    if ('args' in patch) {
      if (patch.args === null || patch.args === undefined || patch.args.length === 0)
        delete preview.args
      else preview.args = patch.args
    }
    if ('port' in patch) {
      if (patch.port === null || patch.port === undefined) delete preview.port
      else preview.port = patch.port
    }
    if ('envFile' in patch) {
      const value = patch.envFile?.trim()
      if (value) preview.envFile = value
      else delete preview.envFile
    }
    if ('env' in patch) {
      if (patch.env === null) delete preview.env
      else if (patch.env) {
        const merged = { ...(props.base.preview?.env ?? {}) }
        for (const [key, value] of Object.entries(patch.env)) {
          const nextValue = value.trim()
          if (nextValue) merged[key] = nextValue
          else delete merged[key]
        }
        if (Object.keys(merged).length > 0) preview.env = merged
        else delete preview.env
      }
    }

    if (Object.keys(preview).length > 0) next.preview = preview
    else delete next.preview
  }

  if (props.patch.features) {
    const features = { ...props.base.features }
    if ('path' in props.patch.features) {
      const value = props.patch.features.path?.trim()
      if (value) features.path = value
      else delete features.path
    }
    if (Object.keys(features).length > 0) next.features = features
    else delete next.features
  }

  if (props.patch.workspaces) {
    const workspaces = { ...(props.base.workspaces ?? {}) }
    if ('agentWorktrees' in props.patch.workspaces) {
      const value = props.patch.workspaces.agentWorktrees
      if (value === null || value === undefined) delete workspaces.agentWorktrees
      else workspaces.agentWorktrees = value
    }
    if (Object.keys(workspaces).length > 0) next.workspaces = workspaces
    else delete next.workspaces
  }

  if (props.patch.project) {
    const project = { ...(props.base.project ?? {}) }
    if ('logoPath' in props.patch.project) {
      const value = props.patch.project.logoPath?.trim()
      if (value) project.logoPath = value
      else delete project.logoPath
    }
    if (Object.keys(project).length > 0) next.project = project
    else delete next.project
  }

  const parsed = projectConfigSchema.safeParse(next)
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'Invalid project configuration.')
  }
  return parsed.data
}

const serializeProjectConfig = (config: ProjectConfig): string => {
  const lines = [
    "import { defineAgentCenterConfig } from '@agent-center/schemas/define'",
    '',
    'export default defineAgentCenterConfig({',
  ]
  const preview = config.preview
  if (preview && Object.keys(preview).length > 0) {
    lines.push('  preview: {')
    if (preview.script) lines.push(`    script: ${quote(preview.script)},`)
    if (preview.npmScript) lines.push(`    npmScript: ${quote(preview.npmScript)},`)
    if (preview.port !== undefined) lines.push(`    port: ${preview.port},`)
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
  if (config.publishing?.website) {
    lines.push('  publishing: {')
    lines.push('    website: {')
    lines.push(`      workflow: ${quote(config.publishing.website.workflow)},`)
    if (config.publishing.website.publicBaseUrl)
      lines.push(
        `      publicBaseUrl: ${quote(config.publishing.website.publicBaseUrl)},`,
      )
    lines.push('    },')
    lines.push('  },')
  }
  if (config.project?.logoPath) {
    lines.push('  project: {')
    lines.push(`    logoPath: ${quote(config.project.logoPath)},`)
    lines.push('  },')
  }
  lines.push('})', '')
  return lines.join('\n')
}

/**
 * Update the authored config from a bounded patch. Setting npmScript or script
 * replaces the other preview runner forms because the schema allows only one.
 * Inline env values merge on save so keys returned without values stay secret.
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
  const next = applyProjectConfigPatch({ base: result.config, patch: props.patch })
  if (props.patch.project?.logoPath) {
    await assertProjectLogoReadable({
      root: props.root,
      logoPath: props.patch.project.logoPath,
    })
  }
  const file = result.file ?? CONFIG_FILE_NAME
  const absolute = resolve(props.root, file)
  // Edit only the values that changed so comments, imports, and hand-written
  // code survive; regenerate the file only when it cannot be edited in place.
  const source = result.file ? await readFile(absolute, 'utf8') : null
  const edited =
    source === null
      ? null
      : editProjectConfigSource({ source, current: result.config, desired: next })
  const text = edited ?? serializeProjectConfig(next)
  if (text !== source)
    await writeFile(
      absolute,
      await formatProjectSourceOrKeep({ root: props.root, path: file, text }),
      'utf8',
    )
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
  defaultPreviewPort: number
  diagnostics?: ProjectConfigDiagnostic[]
}): ProjectConfigView {
  const preview = props.result.config.preview
  const view: ProjectConfigView = {
    config: {
      preview: {
        command: preview?.command ?? null,
        args: preview?.args ?? null,
        script: null,
        npmScript: preview?.npmScript ?? preview?.script ?? null,
        port: preview?.port ?? null,
        defaultPort: props.defaultPreviewPort,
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
      project: {
        logoPath: props.result.config.project?.logoPath ?? null,
      },
    },
    source: props.result.source,
    file: props.result.file,
    configFile: props.result.file ? join(props.root, props.result.file) : null,
    diagnostics: props.diagnostics ?? props.result.diagnostics,
    warnings: props.result.warnings,
  }
  return projectConfigViewSchema.parse(view)
}
