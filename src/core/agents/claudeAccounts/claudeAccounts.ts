import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { mkdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { accountStoreDirectory } from '../accountStore/accountStoreDirectory'

const execFileAsync = promisify(execFile)

export type ClaudeAccount = 'machine' | 'project'

export type ClaudeAuthStatus = {
  signedIn: boolean
  subscriptionAuthenticated?: boolean
  email: string | null
  detail: string
  /**
   * Set when the CLI gave no answer (timed out, crashed, or printed no status).
   * `signedIn` is then false only because nothing is known; callers must not
   * tell the person to sign in on that basis.
   */
  unknown?: boolean
}

/** The Claude Code CLI used for status, sign-in, and agent runs. */
export function resolveClaudeCommand(
  props: { override?: string | null; home?: string } = {},
): string {
  if (props.override) return props.override
  if (process.env.AC_CLAUDE_COMMAND) return process.env.AC_CLAUDE_COMMAND
  // New models need a recent Claude Code, and the standalone install can lag
  // behind the one the Claude desktop app keeps updated. Use the newest.
  const newest = installedClaudeCommands({ home: props.home ?? homedir() }).sort((a, b) =>
    compareVersions(b.version, a.version),
  )[0]
  return newest?.command ?? 'claude'
}

type InstalledClaude = { command: string; version: string }

const versionPattern = /^\d+\.\d+\.\d+$/

/** Compares dotted numeric versions; an unknown version sorts first. */
function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] || 0) - (right[index] || 0)
    if (difference) return difference
  }
  return 0
}

const listDirectory = (directory: string): string[] => {
  try {
    return readdirSync(directory)
  } catch {
    return []
  }
}

/**
 * Claude Code CLIs on this machine: the standalone install, whose link names
 * its version, and the verified copies the Claude desktop app keeps on macOS.
 */
function installedClaudeCommands(props: { home: string }): InstalledClaude[] {
  const found: InstalledClaude[] = []
  const local = join(props.home, '.local', 'bin', 'claude')
  if (existsSync(local)) {
    let version = '0.0.0'
    try {
      const target = basename(realpathSync(local))
      if (versionPattern.test(target)) version = target
    } catch {
      /* An unreadable link still counts as an install of unknown version. */
    }
    found.push({ command: local, version })
  }
  const desktop = join(
    props.home,
    'Library',
    'Application Support',
    'Claude',
    'claude-code',
  )
  for (const version of listDirectory(desktop).filter((name) =>
    versionPattern.test(name),
  )) {
    for (const build of listDirectory(join(desktop, version))) {
      const directory = join(desktop, version, build)
      const command = join(directory, 'claude.app', 'Contents', 'MacOS', 'claude')
      if (existsSync(join(directory, '.verified')) && existsSync(command))
        found.push({ command, version })
    }
  }
  return found
}

const accountsDirectory = (): string =>
  accountStoreDirectory({
    variable: 'AGENT_CENTER_CLAUDE_ACCOUNTS',
    name: 'claude-accounts',
  })

/**
 * The Claude Code config directory for an account. The machine account uses
 * Claude Code's own default (no override). A project account gets an isolated
 * directory so a sign-in there never changes the machine's Claude Code login.
 */
export async function resolveClaudeConfigDir(props: {
  root: string
  account: ClaudeAccount
}): Promise<string | null> {
  if (props.account === 'machine') return null
  const projectPath = await realpath(props.root).catch(() => resolve(props.root))
  const id = createHash('sha256').update(projectPath).digest('hex').slice(0, 24)
  const directory = join(accountsDirectory(), id)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  return directory
}

/** Environment for a Claude Code process using the given config directory. */
export function claudeEnv(props: {
  configDir: string | null
  base?: NodeJS.ProcessEnv
}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...(props.base ?? process.env) }
  // Agent Center may itself run inside Claude Code; never let that session's
  // variables redirect or nest the agent's own Claude Code process.
  delete env.CLAUDECODE
  delete env.CLAUDE_CODE_ENTRYPOINT
  if (props.configDir) env.CLAUDE_CONFIG_DIR = props.configDir
  else delete env.CLAUDE_CONFIG_DIR
  return env
}

const statusCache = new Map<string, { at: number; status: ClaudeAuthStatus }>()
const STATUS_TTL_MS = 5_000
const pendingStatus = new Map<string, Promise<ClaudeAuthStatus>>()

/** Forget cached sign-in status, for example after a sign-in or sign-out. */
export function clearClaudeAuthStatusCache(): void {
  statusCache.clear()
  pendingStatus.clear()
}

/** Reads `claude auth status --json`; a missing CLI reads as signed out. */
export async function readClaudeAuthStatus(props: {
  configDir: string | null
  command?: string
  fresh?: boolean
  base?: NodeJS.ProcessEnv
}): Promise<ClaudeAuthStatus> {
  const command = resolveClaudeCommand({ override: props.command })
  if (props.base)
    return probeClaudeAuthStatus({
      command,
      configDir: props.configDir,
      base: props.base,
    })
  const key = `${command}|${props.configDir ?? ''}`
  const cached = statusCache.get(key)
  if (!props.fresh && cached && Date.now() - cached.at < STATUS_TTL_MS)
    return cached.status
  // Many requests ask at once when a page loads; share one CLI probe.
  const pending = pendingStatus.get(key)
  if (pending) return pending
  const probe = probeClaudeAuthStatus({ command, configDir: props.configDir })
    .then((status) => {
      // A probe that gave no answer keeps the last real answer, so a slow or
      // busy CLI does not flip a signed-in project to signed out and back.
      const previous = statusCache.get(key)?.status
      const settled = status.unknown && previous && !previous.unknown ? previous : status
      statusCache.set(key, { at: Date.now(), status: settled })
      return settled
    })
    .finally(() => pendingStatus.delete(key))
  pendingStatus.set(key, probe)
  return probe
}

async function probeClaudeAuthStatus(props: {
  command: string
  configDir: string | null
  base?: NodeJS.ProcessEnv
}): Promise<ClaudeAuthStatus> {
  const parse = (stdout: string | undefined): ClaudeAuthStatus | null => {
    try {
      const parsed = JSON.parse(stdout ?? '') as {
        loggedIn?: boolean
        authMethod?: string
        apiProvider?: string
        subscriptionType?: string
        email?: string
        account?: { email?: string }
      }
      if (typeof parsed.loggedIn !== 'boolean') return null
      return {
        signedIn: parsed.loggedIn,
        subscriptionAuthenticated:
          parsed.loggedIn &&
          parsed.authMethod === 'claude.ai' &&
          parsed.apiProvider === 'firstParty' &&
          Boolean(parsed.subscriptionType) &&
          parsed.subscriptionType !== 'free',
        email: parsed.email ?? parsed.account?.email ?? null,
        detail: (stdout ?? '').trim(),
      }
    } catch {
      return null
    }
  }
  try {
    const result = await execFileAsync(props.command, ['auth', 'status', '--json'], {
      env: claudeEnv({ configDir: props.configDir, base: props.base }),
      timeout: 5000,
    })
    return (
      parse(result.stdout) ?? {
        signedIn: false,
        email: null,
        detail: result.stdout.trim() || 'Claude Code status unavailable.',
        unknown: true,
      }
    )
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { stdout?: string; stderr?: string }
    // A signed-out CLI can exit non-zero and still print its status.
    const answered = parse(failure.stdout)
    if (answered) return answered
    return {
      signedIn: false,
      email: null,
      detail:
        `${failure.stdout ?? ''}\n${failure.stderr ?? failure.message}`.trim() ||
        'Claude Code status unavailable.',
      // A missing CLI is a real answer: it cannot run, so it reads as signed out.
      ...(failure.code === 'ENOENT' ? {} : { unknown: true }),
    }
  }
}

/**
 * Starts the Claude Code browser sign-in for an account. The CLI opens the
 * browser flow; the renderer polls the status until it completes.
 */
export async function startClaudeLogin(props: {
  configDir: string | null
  command?: string
}): Promise<void> {
  clearClaudeAuthStatusCache()
  const child = spawn(
    resolveClaudeCommand({ override: props.command }),
    ['auth', 'login'],
    {
      env: claudeEnv({ configDir: props.configDir }),
      detached: true,
      stdio: 'ignore',
    },
  )
  await new Promise<void>((resolvePromise, reject) => {
    child.once('error', reject)
    child.once('spawn', () => resolvePromise())
  })
  child.unref()
}

const SIGN_IN_FAILURE =
  /not logged in|please run \/login|invalid api key|oauth token (has )?expired|authentication_error/i

/** Whether a Claude Code failure means the account needs to sign in again. */
export function isClaudeSignInFailure(message: string): boolean {
  return SIGN_IN_FAILURE.test(message)
}
