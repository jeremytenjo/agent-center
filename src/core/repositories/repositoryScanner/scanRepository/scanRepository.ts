import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { FeatureManagerError, ERROR_CODES } from '../../../errors/FeatureManagerError'
import { resolveFeaturesRoot } from '../../featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { extractImports } from '../extractImports/extractImports'

export type ScannedImport = {
  specifier: string
  kind: 'relative' | 'alias' | 'package'
  resolvedPath: string | null
  importedNames: string[]
}

export type ScannedFile = {
  path: string
  exists: boolean
  role: 'planned' | 'dependency'
  imports: ScannedImport[]
  exportedNames: string[]
  size: number | null
}

export type RepositoryScan = {
  files: ScannedFile[]
  missingPaths: string[]
  unplannedFiles: string[]
  directories: string[]
  boundaryViolations: string[]
}

const SUPPORTED_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx']
const RESOLVE_SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.ios.tsx',
  '.native.tsx',
  '.web.tsx',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
]

function toPosix(path: string): string {
  return path.split(sep).join('/')
}

function isWithin(root: string, candidate: string): boolean {
  const path = relative(root, candidate)
  return path !== '' && !path.startsWith('..') && !isAbsolute(path)
}

export async function resolveRepositoryPath(props: {
  root: string
  path: string
}): Promise<{ absolutePath: string; relativePath: string }> {
  const normalized = props.path.replaceAll('\\', '/').trim()
  if (
    normalized.length === 0 ||
    isAbsolute(normalized) ||
    normalized.split('/').includes('..')
  ) {
    throw new FeatureManagerError({
      code: ERROR_CODES.repositoryBoundary,
      message: `Repository path must be a relative path inside the repository: ${props.path}`,
      details: { path: props.path },
    })
  }

  const absolutePath = resolve(props.root, normalized)
  if (!isWithin(props.root, absolutePath) && absolutePath !== props.root) {
    throw new FeatureManagerError({
      code: ERROR_CODES.repositoryBoundary,
      message: `Repository path escapes the configured repository: ${props.path}`,
      details: { path: props.path },
    })
  }

  const existing = await realpath(absolutePath).catch(() => null)
  if (existing) {
    if (!isWithin(props.root, existing) && existing !== props.root) {
      throw new FeatureManagerError({
        code: ERROR_CODES.repositoryBoundary,
        message: `Repository path resolves outside the configured repository: ${props.path}`,
        details: { path: props.path },
      })
    }
    return {
      absolutePath: existing,
      relativePath: toPosix(relative(props.root, existing)),
    }
  }

  return { absolutePath, relativePath: toPosix(relative(props.root, absolutePath)) }
}

async function resolveImportFile(props: {
  root: string
  fromAbsolutePath: string
  specifier: string
  kind: 'relative' | 'alias' | 'package'
}): Promise<string | null> {
  if (props.kind === 'package') return null
  const base =
    props.kind === 'alias'
      ? resolve(props.root, props.specifier.slice(2))
      : resolve(dirname(props.fromAbsolutePath), props.specifier)

  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = `${base}${suffix}`
    const info = await stat(candidate).catch(() => null)
    if (!info?.isFile()) continue
    const existing = await realpath(candidate).catch(() => null)
    if (!existing || (!isWithin(props.root, existing) && existing !== props.root))
      return null
    return existing
  }
  return null
}

function isSourceFile(path: string): boolean {
  return SUPPORTED_EXTENSIONS.some((extension) => path.endsWith(extension))
}

export async function scanRepository(props: {
  root: string
  paths: string[]
  maxFiles?: number
  maxDepth?: number
}): Promise<RepositoryScan> {
  const root = await realpath(props.root)
  const maxFiles = props.maxFiles ?? 400
  const maxDepth = props.maxDepth ?? 2
  const planned = new Set<string>()
  const requested = new Map<string, string>()

  for (const path of props.paths) {
    const resolved = await resolveRepositoryPath({ root, path })
    planned.add(resolved.relativePath)
    requested.set(resolved.relativePath, resolved.absolutePath)
  }

  const files = new Map<string, ScannedFile>()
  const queue: {
    relativePath: string
    absolutePath: string
    depth: number
    role: 'planned' | 'dependency'
  }[] = []
  const unplanned = new Set<string>()
  const boundaryViolations: string[] = []

  for (const [relativePath, absolutePath] of requested) {
    queue.push({ relativePath, absolutePath, depth: 0, role: 'planned' })
  }

  while (queue.length > 0 && files.size < maxFiles) {
    const item = queue.shift()
    if (!item || files.has(item.relativePath)) continue

    const info = await stat(item.absolutePath).catch(() => null)
    if (!info?.isFile()) {
      files.set(item.relativePath, {
        path: item.relativePath,
        exists: false,
        role: item.role,
        imports: [],
        exportedNames: [],
        size: null,
      })
      continue
    }

    const extracted = isSourceFile(item.absolutePath)
      ? extractImports({
          filePath: item.absolutePath,
          source: await readFile(item.absolutePath, 'utf8'),
        })
      : { imports: [], exportedNames: [] }

    const imports: ScannedImport[] = []
    for (const imported of extracted.imports) {
      const resolvedImport = await resolveImportFile({
        root,
        fromAbsolutePath: item.absolutePath,
        specifier: imported.specifier,
        kind: imported.kind,
      })
      if (resolvedImport) {
        const relativeImport = toPosix(relative(root, resolvedImport))
        if (!planned.has(relativeImport)) unplanned.add(relativeImport)
        imports.push({
          specifier: imported.specifier,
          kind: imported.kind,
          resolvedPath: relativeImport,
          importedNames: imported.importedNames,
        })
        if (item.depth < maxDepth && !files.has(relativeImport)) {
          queue.push({
            relativePath: relativeImport,
            absolutePath: resolvedImport,
            depth: item.depth + 1,
            role: 'dependency',
          })
        }
      } else {
        if (imported.kind !== 'package') {
          const candidate =
            imported.kind === 'alias'
              ? resolve(root, imported.specifier.slice(2))
              : resolve(dirname(item.absolutePath), imported.specifier)
          if (!isWithin(root, candidate) && candidate !== root) {
            boundaryViolations.push(toPosix(relative(root, candidate)))
          }
        }
        imports.push({
          specifier: imported.specifier,
          kind: imported.kind,
          resolvedPath: null,
          importedNames: imported.importedNames,
        })
      }
    }

    files.set(item.relativePath, {
      path: item.relativePath,
      exists: true,
      role: item.role,
      imports,
      exportedNames: extracted.exportedNames,
      size: info.size,
    })
  }

  const rootEntries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const directories = rootEntries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith('.') &&
        entry.name !== 'node_modules',
    )
    .map((entry) => entry.name)
    .sort()

  const missingPaths = [...files.values()]
    .filter((file) => !file.exists)
    .map((file) => file.path)
  return {
    files: [...files.values()].sort((left, right) => left.path.localeCompare(right.path)),
    missingPaths,
    unplannedFiles: [...unplanned].sort(),
    directories,
    boundaryViolations: [...new Set(boundaryViolations)].sort(),
  }
}

/**
 * Scan configured top-level folders when callers need an inventory rather than
 * a plan comparison. Access stays inside the repository boundary.
 */
export async function scanRepositoryDirectories(props: {
  root: string
  directories?: string[]
}): Promise<{ directories: string[] }> {
  const root = await realpath(props.root)
  const defaults = new Set([
    'app',
    'app-components',
    'components',
    'data',
    'integrations',
    'features',
  ])
  if (!props.directories) {
    const configured = await resolveFeaturesRoot({ root: props.root }).catch(() => null)
    if (configured) defaults.add(configured.featuresPath)
  }
  const directories = props.directories ?? [...defaults]
  const found: string[] = []
  for (const directory of directories) {
    const resolved = await resolveRepositoryPath({ root, path: directory }).catch(
      () => null,
    )
    if (!resolved) continue
    const info = await stat(resolved.absolutePath).catch(() => null)
    if (info?.isDirectory()) found.push(resolved.relativePath)
  }
  return { directories: found.sort() }
}

export function joinRepositoryPath(props: { root: string; path: string }): string {
  return join(props.root, props.path)
}
