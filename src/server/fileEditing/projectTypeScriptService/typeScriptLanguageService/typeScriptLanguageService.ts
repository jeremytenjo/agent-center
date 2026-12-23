import ts from 'typescript'
import { join, dirname, resolve, sep } from 'node:path'
import {
  resolveProjectFile,
  readProjectFile,
} from '../../../../core/repositories/projectFiles/projectFiles'
import { realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function createSafeSys(root: string): ts.System {
  const library = realpathSync(typescriptRoot)
  const allowed = (value: string): boolean => {
    try {
      const actual = realpathSync(value)
      return inside(root, actual) || inside(library, actual)
    } catch {
      return false
    }
  }
  return {
    ...ts.sys,
    readFile: (file) => (allowed(file) ? ts.sys.readFile(file) : undefined),
    fileExists: (file) => allowed(file) && ts.sys.fileExists(file),
    directoryExists: (dir) => allowed(dir) && ts.sys.directoryExists(dir),
    getDirectories: (dir) =>
      allowed(dir)
        ? ts.sys.getDirectories(dir).filter((name) => allowed(join(dir, name)))
        : [],
    readDirectory: (dir, extensions, exclude, include, depth) =>
      allowed(dir)
        ? (ts.sys.readDirectory(dir, extensions, exclude, include, depth) ?? []).filter(
            allowed,
          )
        : [],
    realpath: (file) => {
      if (!allowed(file)) return file
      return ts.sys.realpath?.(file) ?? file
    },
  }
}

function resolveTsProgram(root: string, target: string, safeSys: ts.System) {
  let dir = dirname(target)
  let config: string | undefined
  while (inside(root, dir)) {
    const candidate = join(dir, 'tsconfig.json')
    if (safeSys.fileExists(candidate)) {
      config = candidate
      break
    }
    if (dir === root) break
    dir = dirname(dir)
  }
  let options: ts.CompilerOptions = {
    allowJs: true,
    checkJs: false,
    noEmit: true,
    skipLibCheck: true,
    esModuleInterop: true,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  }
  let names = [target]
  if (config) {
    const parsed = ts.getParsedCommandLineOfConfigFile(
      config,
      { noEmit: true },
      {
        ...safeSys,
        onUnRecoverableConfigFileDiagnostic: () => {},
      },
    )
    if (parsed) {
      options = { ...parsed.options, noEmit: true, skipLibCheck: true }
      names = parsed.fileNames
      if (!names.includes(target)) names.push(target)
    }
  }
  return { options, names }
}

export type CachedLanguageService = {
  service: ts.LanguageService
  realRoot: string
  configPath?: string
  configMtime: string
  names: Set<string>
  overlay: { path: string; text: string; version: number } | null
  overlayVersion: number
  timer: ReturnType<typeof setTimeout>
}

export function withLanguageService<T>(props: {
  root: string
  target: string
  text: string
  run: (service: ts.LanguageService, realRoot: string) => T
}): T {
  const realRoot = realPathOrSelf(props.root)
  const targetPath = realPathOrSelf(props.target)
  const safeSys = createSafeSys(realRoot)
  const configDir = dirname(targetPath)
  let configPath: string | undefined
  let dir = configDir
  while (inside(realRoot, dir)) {
    const candidate = join(dir, 'tsconfig.json')
    if (safeSys.fileExists(candidate)) {
      configPath = candidate
      break
    }
    if (dir === realRoot) break
    dir = dirname(dir)
  }
  const cacheKey = `${realRoot}::${configPath ?? ''}`
  const configMtime = configPath ? fileMtimeVersion(configPath) : '0'
  let cached = serviceCache.get(cacheKey)
  if (cached && cached.configMtime !== configMtime) {
    evictService(cacheKey)
    cached = undefined
  }
  if (!cached) {
    if (serviceCache.size >= MAX_CACHED_SERVICES) {
      const oldestKey = serviceCache.keys().next().value
      if (oldestKey) evictService(oldestKey)
    }
    const { options, names } = resolveTsProgram(realRoot, targetPath, safeSys)
    const nameSet = new Set(names)
    const entry: CachedLanguageService = {
      service: null as unknown as ts.LanguageService,
      realRoot,
      configPath,
      configMtime,
      names: nameSet,
      overlay: null,
      overlayVersion: 0,
      timer: setTimeout(() => evictService(cacheKey), SERVICE_IDLE_MS).unref(),
    }
    const host: ts.LanguageServiceHost = {
      ...safeSys,
      useCaseSensitiveFileNames: () => true,
      getCompilationSettings: () => options,
      getScriptFileNames: () => [...entry.names],
      getScriptVersion: (fileName: string) => {
        if (entry.overlay && realPathOrSelf(fileName) === entry.overlay.path)
          return `overlay-${entry.overlay.version}`
        return fileMtimeVersion(fileName)
      },
      getCurrentDirectory: () => realRoot,
      getDefaultLibFileName: (opts: ts.CompilerOptions) => ts.getDefaultLibFilePath(opts),
      getScriptSnapshot: (fileName: string) => {
        const content =
          entry.overlay && realPathOrSelf(fileName) === entry.overlay.path
            ? entry.overlay.text
            : safeSys.readFile(fileName)
        return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content)
      },
    }
    entry.service = ts.createLanguageService(host)
    serviceCache.set(cacheKey, entry)
    cached = entry
  } else {
    clearTimeout(cached.timer)
    cached.timer = setTimeout(() => evictService(cacheKey), SERVICE_IDLE_MS).unref()
  }
  cached.names.add(targetPath)
  cached.overlayVersion += 1
  cached.overlay = { path: targetPath, text: props.text, version: cached.overlayVersion }
  try {
    return props.run(cached.service, cached.realRoot)
  } finally {
    cached.overlay = null
  }
}

export async function assertTypeScriptFile(props: { root: string; path: string }) {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path))
    throw new Error(
      'TypeScript intelligence is only available for JavaScript and TypeScript files.',
    )
  const { target } = await resolveProjectFile({ root: props.root, path: props.path })
  await readProjectFile({ root: props.root, path: props.path })
  return target
}

export const typescriptRoot = dirname(require.resolve('typescript/package.json'))

export function realPathOrSelf(value: string): string {
  try {
    return realpathSync(value)
  } catch {
    return resolve(value)
  }
}

export function inside(base: string, value: string): boolean {
  return value === base || value.startsWith(base + sep)
}

export function fileMtimeVersion(fileName: string): string {
  try {
    return String(statSync(fileName).mtimeMs)
  } catch {
    return '0'
  }
}

export const serviceCache = new Map<string, CachedLanguageService>()

export const MAX_CACHED_SERVICES = 4

export const SERVICE_IDLE_MS = 5 * 60_000

export function evictService(key: string): void {
  const entry = serviceCache.get(key)
  if (!entry) return
  clearTimeout(entry.timer)
  serviceCache.delete(key)
  entry.service.dispose()
}
