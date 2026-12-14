import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { realpathSync, statSync } from 'node:fs'
import ts from 'typescript'

import {
  readProjectFile,
  resolveProjectFile,
} from '../../../core/repositories/projectFiles/projectFiles'

const require = createRequire(import.meta.url)
const typescriptRoot = dirname(require.resolve('typescript/package.json'))

const scriptElementKindToCompletionType: Record<string, string> = {
  method: 'method',
  function: 'function',
  'local function': 'function',
  constructor: 'function',
  class: 'class',
  'local class': 'class',
  interface: 'interface',
  type: 'type',
  'type parameter': 'type',
  'primitive type': 'type',
  module: 'namespace',
  'external module name': 'namespace',
  property: 'property',
  getter: 'property',
  setter: 'property',
  'JSX attribute': 'property',
  var: 'variable',
  'local var': 'variable',
  let: 'variable',
  parameter: 'variable',
  const: 'constant',
  enum: 'enum',
  'enum member': 'enum',
  keyword: 'keyword',
  alias: 'variable',
}

function completionTypeFor(kind: string): string {
  return scriptElementKindToCompletionType[kind] ?? 'text'
}

function realPathOrSelf(value: string): string {
  try {
    return realpathSync(value)
  } catch {
    return resolve(value)
  }
}

function identifierPrefixAt(
  text: string,
  position: number,
): { from: number; prefix: string } {
  let from = position
  while (from > 0 && /[\w$]/.test(text[from - 1]!)) from -= 1
  return { from, prefix: text.slice(from, position) }
}

function inside(base: string, value: string): boolean {
  return value === base || value.startsWith(base + sep)
}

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

function fileMtimeVersion(fileName: string): string {
  try {
    return String(statSync(fileName).mtimeMs)
  } catch {
    return '0'
  }
}

type CachedLanguageService = {
  service: ts.LanguageService
  realRoot: string
  configPath?: string
  configMtime: string
  names: Set<string>
  overlay: { path: string; text: string; version: number } | null
  overlayVersion: number
  timer: ReturnType<typeof setTimeout>
}

const serviceCache = new Map<string, CachedLanguageService>()
const MAX_CACHED_SERVICES = 4
const SERVICE_IDLE_MS = 5 * 60_000

function evictService(key: string): void {
  const entry = serviceCache.get(key)
  if (!entry) return
  clearTimeout(entry.timer)
  serviceCache.delete(key)
  entry.service.dispose()
}

function withLanguageService<T>(props: {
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

async function assertTypeScriptFile(props: { root: string; path: string }) {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path))
    throw new Error(
      'TypeScript intelligence is only available for JavaScript and TypeScript files.',
    )
  const { target } = await resolveProjectFile({ root: props.root, path: props.path })
  await readProjectFile({ root: props.root, path: props.path })
  return target
}

export type ProjectCompletionOption = {
  label: string
  type?: string
  detail?: string
  apply?: string
  info?: string
}

export async function findProjectCompletions(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{ from: number; to: number; options: ProjectCompletionOption[] } | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
  if (
    !Number.isInteger(props.position) ||
    props.position < 0 ||
    props.position > props.text.length
  )
    throw new Error('Invalid editor position.')
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  let queryText = props.text
  let queryPosition = props.position
  if (queryPosition === props.text.length && props.text.endsWith('.')) {
    queryText = `${props.text}x`
    queryPosition = queryText.length - 1
  }
  const { from: prefixFrom, prefix } = identifierPrefixAt(props.text, props.position)
  const lowerPrefix = prefix.toLowerCase()
  return withLanguageService({
    root: props.root,
    target,
    text: queryText,
    run: (service) => {
      const requestPosition = queryPosition
      const triggerDot =
        requestPosition > 0 &&
        requestPosition <= queryText.length &&
        queryText[requestPosition - 1] === '.'
      const info = service.getCompletionsAtPosition(target, requestPosition, {
        includeExternalModuleExports: !triggerDot && lowerPrefix.length >= 2,
        includeInsertTextCompletions: true,
        ...(triggerDot
          ? {
              triggerCharacter: '.',
              triggerKind: ts.CompletionTriggerKind.TriggerCharacter,
            }
          : {}),
      })
      if (!info?.entries.length) return null
      const span = info.optionalReplacementSpan
      const from = span
        ? Math.max(0, Math.min(span.start, props.text.length))
        : triggerDot
          ? props.position
          : prefixFrom
      const to = span
        ? Math.max(from, Math.min(span.start + span.length, props.text.length))
        : props.position
      const filtered = lowerPrefix
        ? info.entries
            .filter((entry) => entry.name.toLowerCase().includes(lowerPrefix))
            .sort((left, right) => {
              const leftStarts = left.name.toLowerCase().startsWith(lowerPrefix) ? 0 : 1
              const rightStarts = right.name.toLowerCase().startsWith(lowerPrefix) ? 0 : 1
              if (leftStarts !== rightStarts) return leftStarts - rightStarts
              return left.sortText.localeCompare(right.sortText)
            })
        : [...info.entries].sort((left, right) =>
            left.sortText.localeCompare(right.sortText),
          )
      const options = filtered.slice(0, 60).map((entry) => {
        const source = entry.sourceDisplay
          ? ts.displayPartsToString(entry.sourceDisplay)
          : typeof entry.source === 'string'
            ? entry.source
            : ''
        const detail = source.trim() || undefined
        return {
          label: entry.name,
          type: completionTypeFor(String(entry.kind)),
          detail,
          apply: entry.insertText || entry.name,
        }
      })
      return options.length ? { from, to, options } : null
    },
  })
}

export async function findProjectDefinition(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{ definition: { path: string; line: number; column: number } | null }> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return { definition: null }
  if (
    !Number.isInteger(props.position) ||
    props.position < 0 ||
    props.position > props.text.length
  )
    throw new Error('Invalid editor position.')
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  const located = withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service, realRoot) => {
      const definitions = service.getDefinitionAtPosition(target, props.position) ?? []
      const program = service.getProgram()
      return definitions.flatMap((definition) => {
        const file = resolve(definition.fileName)
        let resolved = file
        try {
          resolved = realpathSync(file)
        } catch {
          return []
        }
        if (!inside(realRoot, resolved)) return []
        const source = program?.getSourceFile(definition.fileName)
        if (!source) return []
        const location = source.getLineAndCharacterOfPosition(definition.textSpan.start)
        const rel = relative(realRoot, resolved).split(sep).join('/')
        return [{ path: rel, line: location.line + 1, column: location.character + 1 }]
      })
    },
  })
  for (const definition of located) {
    if (!definition.path || definition.path === '..' || definition.path.startsWith('../'))
      continue
    try {
      await readProjectFile({ root: props.root, path: definition.path })
      return { definition }
    } catch {
      continue
    }
  }
  return { definition: null }
}

export async function findProjectHover(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{ contents: string; from: number; to: number } | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const quick = service.getQuickInfoAtPosition(target, props.position)
      if (!quick) return null
      const display = ts.displayPartsToString(quick.displayParts)
      const docs = quick.documentation ? ts.displayPartsToString(quick.documentation) : ''
      const tags = (quick.tags ?? [])
        .map((tag) => `@${tag.name} ${ts.displayPartsToString(tag.text ?? [])}`)
        .join('\n')
      const contents = [display, docs, tags].filter(Boolean).join('\n\n')
      if (!contents) return null
      return {
        contents,
        from: quick.textSpan.start,
        to: quick.textSpan.start + quick.textSpan.length,
      }
    },
  })
}

export async function findProjectSignatureHelp(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<{
  label: string
  parameters: { label: string; documentation?: string }[]
  activeParameter: number
  from: number
} | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const help = service.getSignatureHelpItems(target, props.position, undefined)
      if (!help?.items.length) return null
      const item = help.items[help.selectedItemIndex ?? 0]!
      const parameters =
        item.parameters?.map((param) => ({
          label: ts.displayPartsToString(param.displayParts),
          documentation: param.documentation
            ? ts.displayPartsToString(param.documentation)
            : undefined,
        })) ?? []
      const label = [
        ...item.prefixDisplayParts,
        ...(item.parameters ?? []).flatMap((param, index) =>
          index === 0
            ? param.displayParts
            : [...(item.separatorDisplayParts ?? []), ...param.displayParts],
        ),
        ...item.suffixDisplayParts,
      ]
      return {
        label: ts.displayPartsToString(label),
        parameters,
        activeParameter: Math.min(
          help.argumentIndex ?? 0,
          Math.max(0, parameters.length - 1),
        ),
        from: help.applicableSpan.start,
      }
    },
  })
}

export type DocumentSymbol = {
  name: string
  kind: string
  line: number
  children: DocumentSymbol[]
}

function mapNavigationTree(
  node: ts.NavigationTree,
  source: ts.SourceFile,
): DocumentSymbol {
  const line = node.spans[0]
    ? source.getLineAndCharacterOfPosition(node.spans[0].start).line + 1
    : 1
  return {
    name: node.text,
    kind: String(node.kind),
    line,
    children: (node.childItems ?? []).map((child) => mapNavigationTree(child, source)),
  }
}

export async function findProjectDocumentSymbols(props: {
  root: string
  path: string
  text: string
}): Promise<DocumentSymbol[]> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return []
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const source = service.getProgram()?.getSourceFile(target)
      if (!source) return []
      const tree = service.getNavigationTree(target)
      return tree.childItems?.map((child) => mapNavigationTree(child, source)) ?? []
    },
  })
}

export type CodeAction = {
  title: string
  edits: { from: number; to: number; insert: string }[]
}

function editsFromFileChanges(
  changes: readonly ts.FileTextChanges[],
  target: string,
): CodeAction['edits'] {
  const realTarget = realPathOrSelf(target)
  const edits: CodeAction['edits'] = []
  changes.forEach((change) => {
    if (realPathOrSelf(change.fileName) !== realTarget) return
    change.textChanges.forEach((textChange) => {
      edits.push({
        from: textChange.span.start,
        to: textChange.span.start + textChange.span.length,
        insert: textChange.newText,
      })
    })
  })
  return edits
}

export async function findProjectCodeActions(props: {
  root: string
  path: string
  text: string
  position: number
}): Promise<CodeAction[]> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return []
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const program = service.getProgram()
      const source = program?.getSourceFile(target)
      if (!source) return []
      const diagnostics = [
        ...program!.getSyntacticDiagnostics(source),
        ...program!.getSemanticDiagnostics(source),
      ].filter((diagnostic) => {
        const start = diagnostic.start ?? 0
        const end = start + (diagnostic.length ?? 0)
        return props.position >= start && props.position <= end
      })
      const formatOptions: ts.FormatCodeSettings = {}
      const preferences: ts.UserPreferences = {
        includeCompletionsForModuleExports: true,
        importModuleSpecifierPreference: 'shortest',
      }
      const fixes = service.getCodeFixesAtPosition(
        target,
        props.position,
        Math.min(props.position + 1, props.text.length),
        diagnostics.map((diagnostic) => diagnostic.code),
        formatOptions,
        preferences,
      )
      const actions: CodeAction[] = []
      fixes.slice(0, 20).forEach((fix) => {
        const edits = editsFromFileChanges(fix.changes, target)
        if (edits.length) actions.push({ title: fix.description || fix.fixName, edits })
      })
      return actions
    },
  })
}

export async function organizeProjectImports(props: {
  root: string
  path: string
  text: string
}): Promise<{ text: string } | null> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return null
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const changes = service.organizeImports({ type: 'file', fileName: target }, {}, {})
      const edits = editsFromFileChanges(changes, target).sort((a, b) => b.from - a.from)
      if (!edits.length) return { text: props.text }
      let next = props.text
      edits.forEach((edit) => {
        next = next.slice(0, edit.from) + edit.insert + next.slice(edit.to)
      })
      return { text: next }
    },
  })
}

export async function diagnoseTypeScriptFile(props: {
  root: string
  path: string
  text: string
}): Promise<
  {
    from: number
    to: number
    severity: 'error' | 'warning'
    message: string
    source: string
  }[]
> {
  if (!/\.[cm]?[jt]sx?$/i.test(props.path)) return []
  const target = realPathOrSelf(await assertTypeScriptFile(props))
  return withLanguageService({
    root: props.root,
    target,
    text: props.text,
    run: (service) => {
      const program = service.getProgram()
      const source = program?.getSourceFile(target)
      if (!source) return []
      const diagnostics = [
        ...program!.getSyntacticDiagnostics(source),
        ...program!.getSemanticDiagnostics(source),
      ]
      return diagnostics.slice(0, 200).map((diagnostic) => ({
        from: diagnostic.start ?? 0,
        to: (diagnostic.start ?? 0) + Math.max(diagnostic.length ?? 1, 1),
        severity:
          diagnostic.category === ts.DiagnosticCategory.Error
            ? ('error' as const)
            : ('warning' as const),
        message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
        source: 'TypeScript',
      }))
    },
  })
}
