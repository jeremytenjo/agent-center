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
  const offenders = sourceFiles({ prefixes: ['src/core'] }).filter((file) =>
    /from '(react|react-dom|vite)(\/[^']*)?'|from '(\.\.\/)+(server|components|pages|hooks|cli|mcp)\//.test(
      read(file),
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

test('only src/lib/host reads the desktop bridge, so components run on the web too', () => {
  const offenders = sourceFiles({ prefixes: ['src'] })
    .filter((file) => !file.startsWith('src/lib/host/'))
    .filter((file) => /window\.agentCenterDesktop/.test(read(file)))
  assert.deepEqual(offenders, [], 'Use desktopBridge() from src/lib/host/host.')
})

/** Repository-relative file a relative import specifier resolves to. */
function resolveImport(props: { from: string; specifier: string }): string | null {
  const base = resolve(dirname(props.from), props.specifier)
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

function relativeImports(file: string): string[] {
  return [...read(file).matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']+)'/g)]
    .map((match) => resolveImport({ from: file, specifier: match[1]! }))
    .filter((target): target is string => target !== null)
}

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
