import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { test } from 'node:test'

/** Source files tracked by git, so build output and dependencies stay out. */
function sourceFiles(props: { prefixes: string[] }): string[] {
  return execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', ...props.prefixes],
    {
      encoding: 'utf8',
    },
  )
    .split('\n')
    .filter((file) => /\.(ts|tsx|mts|cts)$/.test(file) && !file.endsWith('.d.ts'))
    .filter((file) => {
      try {
        readFileSync(file)
        return true
      } catch {
        return false
      }
    })
}

const read = (file: string): string => readFileSync(file, 'utf8')

const oversizedFiles = JSON.parse(
  read('tests/architecture/oversizedFiles.json'),
) as Record<string, number>

test('core stays framework-free and never imports the server, CLI, MCP or UI', () => {
  const offenders = sourceFiles({ prefixes: ['src/core'] }).filter(
    (file) =>
      /from '(react|react-dom|vite)(\/[^']*)?'/.test(read(file)) ||
      localImports(file).some((target) =>
        /^src\/(server|components|pages|app|cli|mcp)\/|^src\/modules\/[^/]+\/(ui|lib|server|cli)\//.test(
          target,
        ),
      ),
  )
  assert.deepEqual(offenders, [])
})

test('only core/git starts the git binary', () => {
  const spawnsGit =
    /\b(spawn|spawnSync|execFile|execFileSync|execFileAsync|exec|execSync|run|git|execGit)\(\s*['"]git['"]/
  const offenders = sourceFiles({ prefixes: ['src', 'desktop'] })
    .filter((file) => !file.startsWith('src/core/git/'))
    .filter((file) => spawnsGit.test(read(file)))
  assert.deepEqual(
    offenders,
    [],
    'Use runGit, runGitSync or runGitOrThrow from src/core/git/runGit.',
  )
})

test('only core/runtime reads or sets the feature binding', () => {
  const offenders = sourceFiles({ prefixes: ['src'] })
    .filter((file) => file !== 'src/core/runtime/boundFeature/boundFeature.ts')
    .filter((file) =>
      /process\.env\.AC_FEATURE_ID|process\.env\[['"]AC_FEATURE_ID['"]\]/.test(
        read(file),
      ),
    )
  assert.deepEqual(
    offenders,
    [],
    'Use readBoundFeature or bindFeature from src/core/runtime/boundFeature.',
  )
})

test('only src/utils/host reads the desktop bridge, so components run on the web too', () => {
  const offenders = sourceFiles({ prefixes: ['src'] })
    .filter((file) => !file.startsWith('src/utils/host/'))
    .filter((file) => /window\.agentCenterDesktop/.test(read(file)))
  assert.deepEqual(offenders, [], 'Use desktopBridge() from src/utils/host/host/host.')
})

/** Repository-relative file a relative or `@agent-center/` import specifier resolves to. */
function resolveImport(props: { from: string; specifier: string }): string | null {
  const base = props.specifier.startsWith('@agent-center/')
    ? resolve('src', props.specifier.slice('@agent-center/'.length))
    : resolve(dirname(props.from), props.specifier)
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ]
  const found = candidates.find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  )
  return found ? relative(process.cwd(), found) : null
}

/** Repository files a source file imports, statically or with import(). */
function relativeImports(file: string): string[] {
  return importTargets({
    file,
    pattern: /(?:from|import\()\s*'((?:\.{1,2}\/|@agent-center\/)[^']+)'/g,
  })
}

/** Repository files a source file imports, including side-effect imports. */
function localImports(file: string): string[] {
  return importTargets({
    file,
    pattern: /(?:from|import\(|import)\s*'((?:\.{1,2}\/|@agent-center\/)[^']+)'/g,
  })
}

/** Repository files a source file imports statically; import() is left out. */
function staticImports(file: string): string[] {
  return importTargets({
    file,
    pattern: /from\s*'((?:\.{1,2}\/|@agent-center\/)[^']+)'/g,
  })
}

function importTargets(props: { file: string; pattern: RegExp }): string[] {
  return [...read(props.file).matchAll(props.pattern)]
    .map((match) => resolveImport({ from: props.file, specifier: match[1]! }))
    .filter((target): target is string => target !== null)
}

/** `src/modules/<name>/<layer>` for a file inside a module layer, else null. */
const moduleLayerOf = (file: string): { module: string; layer: string } | null => {
  const match = file.match(/^src\/modules\/([^/]+)\/([^/]+)\//)
  return match ? { module: match[1]!, layer: match[2]! } : null
}

test('a module layer with an index is reached through it', () => {
  // Layers without an index.ts are imported file by file. The content module
  // has its own list of entry points below. A lazy import() may name one
  // component file, so it stays a separate chunk.
  const offenders = sourceFiles({ prefixes: ['src', 'desktop'] }).flatMap((file) =>
    staticImports(file)
      .filter((target) => {
        const layer = moduleLayerOf(target)
        if (!layer || layer.module === 'content') return false
        if (file.startsWith(`src/modules/${layer.module}/`)) return false
        const layerRoot = `src/modules/${layer.module}/${layer.layer}/`
        const indexes = [`${layerRoot}index.ts`, `${layerRoot}index.tsx`]
        if (!indexes.some((index) => existsSync(index))) return false
        // core/databaseSchemas.ts is the database registry's entry point.
        const entryPoints = [
          ...indexes,
          `src/modules/${layer.module}/core/databaseSchemas.ts`,
        ]
        return !entryPoints.includes(target)
      })
      .map((target) => `${file} -> ${target}`),
  )
  assert.deepEqual(offenders, [], 'Import a module layer from its index.')
})

test('barrels never chain: an index file never re-exports another index file', () => {
  const offenders = sourceFiles({ prefixes: ['src'] })
    .filter((file) => /\/index\.tsx?$/.test(file))
    .flatMap((file) =>
      localImports(file)
        .filter((target) => /\/index\.tsx?$/.test(target))
        .map((target) => `${file} -> ${target}`),
    )
  assert.deepEqual(offenders, [], 'Re-export from the defining file, not another index.')
})

test('a module lib never imports its UI, server or CLI layers', () => {
  const offenders = sourceFiles({ prefixes: ['src/modules'] })
    .filter((file) => moduleLayerOf(file)?.layer === 'lib')
    .flatMap((file) => {
      const own = moduleLayerOf(file)!.module
      return localImports(file)
        .filter((target) =>
          new RegExp(`^src/modules/${own}/(ui|server|cli)/`).test(target),
        )
        .map((target) => `${file} -> ${target}`)
    })
  assert.deepEqual(offenders, [])
})

test('module core never imports a server, UI, lib or CLI layer, or the app UI', () => {
  const offenders = sourceFiles({ prefixes: ['src/modules'] })
    .filter((file) => moduleLayerOf(file)?.layer === 'core')
    .flatMap((file) =>
      localImports(file)
        .filter((target) =>
          /^src\/(server|components|pages|app|cli|mcp)\/|^src\/modules\/[^/]+\/(ui|lib|server|cli)\//.test(
            target,
          ),
        )
        .map((target) => `${file} -> ${target}`),
    )
  assert.deepEqual(offenders, [])
})

test('code Node loads imports with relative paths, never the @agent-center alias', () => {
  // The CLI and agents run tsx from other folders, where tsconfig paths do not
  // resolve, so everything reachable from a Node entry point stays relative.
  const isNodeRoot = (file: string) =>
    /^src\/(core|server|cli|mcp|schemas)\/|^src\/modules\/[^/]+\/(core|server|cli)\/|^desktop\//.test(
      file,
    )
  const queue = sourceFiles({ prefixes: ['src', 'desktop'] }).filter(isNodeRoot)
  const reached = new Set<string>()
  while (queue.length > 0) {
    const file = queue.pop()!
    if (reached.has(file)) continue
    reached.add(file)
    queue.push(...localImports(file).filter((target) => /\.tsx?$/.test(target)))
  }
  const offenders = [...reached].filter((file) =>
    /(?:from|import\(|import)\s*'@agent-center\/(?!schemas\/define')/.test(read(file)),
  )
  assert.deepEqual(offenders, [], 'Use a relative import in code the Node side loads.')
})

test('the server never imports a module UI or lib layer', () => {
  const offenders = sourceFiles({ prefixes: ['src/server'] }).flatMap((file) =>
    localImports(file)
      .filter((target) => /^src\/modules\/[^/]+\/(ui|lib)\//.test(target))
      .map((target) => `${file} -> ${target}`),
  )
  assert.deepEqual(offenders, [])
})

const CONTENT_MODULE = 'src/modules/content/'
const CONTENT_ENTRY_POINTS = [
  'src/modules/content/core/index.ts',
  'src/modules/content/core/databaseSchemas.ts',
  'src/modules/content/core/coreHooks.ts',
  'src/modules/content/server/index.ts',
  'src/modules/content/ui/index.tsx',
  'src/modules/content/ui/index.ts',
  'src/modules/content/cli/index.ts',
]

test('the content module is reached only through its entry points', () => {
  const offenders = sourceFiles({ prefixes: ['src', 'desktop'] })
    .filter((file) => !file.startsWith(CONTENT_MODULE))
    .flatMap((file) =>
      relativeImports(file)
        .filter(
          (target) =>
            target.startsWith(CONTENT_MODULE) && !CONTENT_ENTRY_POINTS.includes(target),
        )
        .map((target) => `${file} -> ${target}`),
    )
  assert.deepEqual(
    offenders,
    [],
    'Import the content module from its core, server, ui or cli index.',
  )
})

test('src/core reaches the content module only through coreHooks and databaseSchemas', () => {
  const offenders = sourceFiles({ prefixes: ['src/core'] }).flatMap((file) =>
    relativeImports(file)
      .filter(
        (target) =>
          target.startsWith(CONTENT_MODULE) &&
          target !== 'src/modules/content/core/coreHooks.ts' &&
          target !== 'src/modules/content/core/databaseSchemas.ts',
      )
      .map((target) => `${file} -> ${target}`),
  )
  assert.deepEqual(
    offenders,
    [],
    'The full content entry loads publishing and forms an import cycle with core.',
  )
})

test('the content module core never imports its server, UI or CLI layers, or the app UI', () => {
  const offenders = sourceFiles({ prefixes: ['src/modules/content/core'] }).flatMap(
    (file) =>
      relativeImports(file)
        .filter((target) =>
          /^src\/(modules\/content\/(server|ui|cli)|server|components|pages|hooks|cli|mcp)\//.test(
            target,
          ),
        )
        .map((target) => `${file} -> ${target}`),
  )
  assert.deepEqual(offenders, [])
})

const MAX_LINES = 800

test(`source files stay under ${MAX_LINES} lines, and oversized ones only shrink`, () => {
  const allowance = oversizedFiles
  const problems: string[] = []
  const sizes = new Map(
    sourceFiles({ prefixes: ['src', 'desktop', 'scripts', 'packages'] }).map((file) => [
      file,
      read(file).split('\n').length,
    ]),
  )
  sizes.forEach((lines, file) => {
    const limit = allowance[file] ?? MAX_LINES
    if (lines > limit)
      problems.push(
        allowance[file]
          ? `${file} grew to ${lines} lines (allowance ${limit}). Split it instead.`
          : `${file} has ${lines} lines (limit ${MAX_LINES}). Split it.`,
      )
  })
  Object.entries(allowance).forEach(([file, limit]) => {
    const lines = sizes.get(file)
    if (lines === undefined || lines <= MAX_LINES)
      problems.push(
        `${file} no longer needs an allowance: remove it from tests/architecture/oversizedFiles.json.`,
      )
    else if (lines < limit)
      problems.push(
        `${file} shrank to ${lines} lines: lower its allowance from ${limit}.`,
      )
  })
  assert.deepEqual(problems, [])
})

const DESKTOP_MAIN_MAX_LINES = 450

test(`desktop/main.ts stays a composition root under ${DESKTOP_MAIN_MAX_LINES} lines`, () => {
  const source = read('desktop/main.ts')
  const lines = source.split('\n').length
  // It creates and connects services; behavior and IPC routes live in their modules.
  assert.ok(
    lines <= DESKTOP_MAIN_MAX_LINES,
    `desktop/main.ts has ${lines} lines (limit ${DESKTOP_MAIN_MAX_LINES}). Move the new behavior into a desktop module.`,
  )
  assert.doesNotMatch(
    source,
    /\bchannel:\s*'|ipcRouteFor\s*</,
    'desktop/main.ts defines an IPC route. Put it in its module’s route table and list the table in registerIpcRoutes.',
  )
})
