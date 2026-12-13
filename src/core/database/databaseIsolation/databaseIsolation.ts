import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveUserDataDirectory } from '../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { DATABASE_ERROR_REASONS, DatabaseError } from '../databaseError/databaseError'

/** The environment variable that lets a development checkout migrate the primary database. */
export const allowDevelopmentMigrationsVariable =
  'AGENT_CENTER_ALLOW_DEVELOPMENT_MIGRATIONS'

/** Resolves symlinks for the deepest existing ancestor so a new file compares like an existing one. */
export function canonicalPath(props: { target: string }): { canonical: string } {
  const missing: string[] = []
  let current = path.resolve(props.target)
  while (!existsSync(current)) {
    const parent = path.dirname(current)
    if (parent === current) break
    missing.unshift(path.basename(current))
    current = parent
  }
  return { canonical: path.join(realpathSync(current), ...missing) }
}

/**
 * The installation's default user data folder, ignoring every override
 * (`AGENT_CENTER_USER_DATA`, `AGENT_CENTER_DATABASE_PATH`). This is where the
 * user's real data lives, so isolation compares against it.
 */
export function primaryUserDataDirectory(props: {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
}): { userDataDirectory: string } {
  const env = props.env ?? process.env
  return resolveUserDataDirectory({
    env: { APPDATA: env.APPDATA, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME },
    platform: props.platform,
    home: props.home,
  })
}

/** True when `target` is the given file inside the installation's default user data folder. */
export function isPrimaryDataFile(props: {
  target: string
  fileName: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
}): { primary: boolean } {
  const primaryFile = path.join(
    primaryUserDataDirectory({
      env: props.env,
      platform: props.platform,
      home: props.home,
    }).userDataDirectory,
    props.fileName,
  )
  return {
    primary:
      canonicalPath({ target: props.target }).canonical ===
      canonicalPath({ target: primaryFile }).canonical,
  }
}

const testFilePattern = /\.(test|spec)\.[cm]?[jt]sx?$/

/**
 * Whether this process runs as part of an automated test. It looks at every
 * runner this repository uses, so a test file started on its own (without
 * `tests/setupTestEnv.ts`) is still recognized: node:test marks its file
 * processes with `NODE_TEST_CONTEXT`, Vitest sets `VITEST`, Playwright workers
 * set `TEST_WORKER_INDEX`, npm sets `npm_lifecycle_event` for `npm run test*`,
 * and the repository's own fixtures set `AGENT_CENTER_TEST`. Child processes
 * inherit these markers with the environment.
 */
export function detectTestProcess(props: {
  env?: NodeJS.ProcessEnv
  argv?: string[]
  execArgv?: string[]
}): { test: boolean; signal?: string } {
  const env = props.env ?? process.env
  const argv = props.argv ?? process.argv
  const execArgv = props.execArgv ?? process.execArgv
  const signals: [string, boolean][] = [
    ['AGENT_CENTER_TEST', env.AGENT_CENTER_TEST === '1'],
    ['NODE_TEST_CONTEXT', Boolean(env.NODE_TEST_CONTEXT)],
    ['VITEST', Boolean(env.VITEST || env.VITEST_WORKER_ID)],
    ['TEST_WORKER_INDEX', env.TEST_WORKER_INDEX !== undefined],
    ['npm_lifecycle_event', /^test(:|$)/.test(env.npm_lifecycle_event ?? '')],
    ['--test', execArgv.some((flag) => flag === '--test' || flag.startsWith('--test-'))],
    ['test file', argv.slice(1).some((arg) => testFilePattern.test(arg))],
  ]
  const match = signals.find((entry) => entry[1])
  return match ? { test: true, signal: match[0] } : { test: false }
}

/**
 * Fails closed when an automated test would open one of the installation's own
 * data files (the primary database or the activity intake). Tests must name an
 * isolated location (`AGENT_CENTER_DATABASE_PATH`, `AGENT_CENTER_USER_DATA` or
 * an explicit path); there is no fallback to the user's data.
 */
export function assertTestIsolation(props: {
  target: string
  fileName: string
  env?: NodeJS.ProcessEnv
  argv?: string[]
  execArgv?: string[]
  home?: string
  platform?: NodeJS.Platform
}): { target: string } {
  const detected = detectTestProcess({
    env: props.env,
    argv: props.argv,
    execArgv: props.execArgv,
  })
  if (!detected.test) return { target: props.target }
  if (
    !isPrimaryDataFile({
      target: props.target,
      fileName: props.fileName,
      env: props.env,
      home: props.home,
      platform: props.platform,
    }).primary
  )
    return { target: props.target }
  throw new DatabaseError({
    reason: DATABASE_ERROR_REASONS.testIsolationRequired,
    message: `A test process (${detected.signal}) tried to open the installation's ${props.fileName}. Tests must use an isolated database: run them through npm run test, import tests/setupTestEnv.ts, or set AGENT_CENTER_DATABASE_PATH to a temporary file. Nothing was opened.`,
    details: { signal: detected.signal, file: props.fileName },
  })
}

/** The folder this Agent Center code runs from: the checkout or host snapshot. */
export function resolveCodeHome(props: { env?: NodeJS.ProcessEnv }): {
  codeHome?: string
} {
  const env = props.env ?? process.env
  // This module's own location wins: an agent shell inherits AGENT_CENTER_HOME
  // from the host snapshot but may run code from a working checkout.
  const url = typeof import.meta.url === 'string' ? import.meta.url : ''
  // A CommonJS bundle (the desktop's notification worker) has no
  // import.meta.url; its own file name locates it instead.
  const file = url.startsWith('file:')
    ? fileURLToPath(url)
    : typeof __filename === 'string'
      ? __filename
      : ''
  if (file) {
    let current = path.dirname(file)
    for (;;) {
      if (existsSync(path.join(current, 'package.json'))) return { codeHome: current }
      const parent = path.dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  const configured = env.AGENT_CENTER_HOME?.trim()
  return configured ? { codeHome: path.resolve(configured) } : {}
}

/**
 * A development instance runs from a Git working checkout rather than from a
 * pinned host snapshot (`<userData>/host/`). Its schemas may contain migrations
 * that are still being written, so it must not apply them to the user's
 * primary database by itself.
 */
export function isDevelopmentCheckout(props: {
  env?: NodeJS.ProcessEnv
  home?: string
  platform?: NodeJS.Platform
  codeHome?: string
}): { development: boolean } {
  const codeHome = props.codeHome ?? resolveCodeHome({ env: props.env }).codeHome
  if (!codeHome || !existsSync(path.join(codeHome, '.git'))) return { development: false }
  const hostRoot = canonicalPath({
    target: path.join(
      primaryUserDataDirectory({
        env: props.env,
        home: props.home,
        platform: props.platform,
      }).userDataDirectory,
      'host',
    ),
  }).canonical
  const relative = path.relative(hostRoot, canonicalPath({ target: codeHome }).canonical)
  const inSnapshot =
    relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
  return { development: !inSnapshot }
}

/**
 * Refuses to let a development checkout apply pending migrations to the
 * installation's primary database on its own. Hot reloads and agent edits run
 * this code, so an unfinished migration would otherwise become permanent in the
 * user's database and later fail its checksum. `ac database migrate` (or
 * `AGENT_CENTER_ALLOW_DEVELOPMENT_MIGRATIONS=1`) applies them deliberately; an
 * isolated profile (`AGENT_CENTER_USER_DATA`, `AGENT_CENTER_DATABASE_PATH`) is
 * never affected.
 */
export function assertDevelopmentMigrationAllowed(props: {
  databasePath: string
  fileName: string
  pending: { owner: string; versions: number[] }[]
  allow?: boolean
  env?: NodeJS.ProcessEnv
  home?: string
  platform?: NodeJS.Platform
  codeHome?: string
}): { allowed: true } {
  const env = props.env ?? process.env
  if (
    props.pending.length === 0 ||
    props.allow ||
    env[allowDevelopmentMigrationsVariable] === '1'
  )
    return { allowed: true }
  if (
    !isPrimaryDataFile({
      target: props.databasePath,
      fileName: props.fileName,
      env,
      home: props.home,
      platform: props.platform,
    }).primary
  )
    return { allowed: true }
  if (
    !isDevelopmentCheckout({
      env,
      home: props.home,
      platform: props.platform,
      codeHome: props.codeHome,
    }).development
  )
    return { allowed: true }
  const summary = props.pending
    .map((entry) => `${entry.owner} v${entry.versions.join(', v')}`)
    .join('; ')
  throw new DatabaseError({
    reason: DATABASE_ERROR_REASONS.developmentMigrationRefused,
    message: `This Agent Center runs from a development checkout and has migrations the primary database has not applied (${summary}). They were not applied automatically, so an unfinished migration cannot reach your data. Run npm run db:migrate once they are final, or use an isolated profile with AGENT_CENTER_USER_DATA. The database was not changed.`,
    details: { pending: props.pending },
  })
}
