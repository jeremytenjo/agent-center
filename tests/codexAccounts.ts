import { execFile, spawn } from 'node:child_process'
import { resolveCodexCommand } from './codexCommand'
import { accountStoreDirectory } from '../accountStore/accountStoreDirectory'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export type CodexAccount = {
  id: string
  name: string
  home: string
  projectPath: string | null
  projectName: string | null
  /** True when this project owns the account; shared accounts are selected manually. */
  owned: boolean
}

type StoredAccount = {
  id: string
  name: string
  home: string
  projectPath?: string
  projectName?: string
}

type StoredAccounts = {
  schemaVersion: 1
  accounts: StoredAccount[]
}

const directory = (): string =>
  accountStoreDirectory({
    variable: 'AGENT_CENTER_CODEX_ACCOUNTS',
    name: 'codex-accounts',
  })
const accountsFile = (): string => join(directory(), 'accounts.json')

const projectAccountPromises = new Map<string, Promise<CodexAccount>>()

function validAccount(value: unknown): value is StoredAccount {
  if (!value || typeof value !== 'object') return false
  const account = value as Record<string, unknown>
  return (
    typeof account.id === 'string' &&
    typeof account.name === 'string' &&
    typeof account.home === 'string' &&
    account.id.length > 0 &&
    account.name.length > 0 &&
    account.home.length > 0 &&
    account.id !== 'machine'
  )
}

async function readStored(): Promise<StoredAccount[]> {
  try {
    const value: unknown = JSON.parse(await readFile(accountsFile(), 'utf8'))
    const accounts = (value as { accounts?: unknown })?.accounts
    return Array.isArray(accounts) ? accounts.filter(validAccount) : []
  } catch {
    return []
  }
}

async function writeStored(accounts: StoredAccount[]): Promise<void> {
  await mkdir(directory(), { recursive: true, mode: 0o700 })
  await chmod(directory(), 0o700).catch(() => undefined)
  const target = accountsFile()
  await writeFile(
    target,
    `${JSON.stringify({ schemaVersion: 1, accounts } satisfies StoredAccounts, null, 2)}\n`,
    { mode: 0o600 },
  )
}

async function projectIdentity(props: { root: string }): Promise<{
  projectPath: string
  projectName: string
}> {
  const projectPath = await realpath(props.root).catch(() => resolve(props.root))
  return { projectPath, projectName: basename(projectPath) }
}

function publicAccount(props: { account: StoredAccount; owned: boolean }): CodexAccount {
  return {
    id: props.account.id,
    name: props.account.name,
    home: props.account.home,
    projectPath: props.account.projectPath ?? null,
    projectName: props.account.projectName ?? null,
    owned: props.owned,
  }
}

/**
 * Every project owns a Codex account by default. It uses an isolated CODEX_HOME
 * so a sign-in in one project never leaks into another. The account is stored
 * alongside manually created accounts so another project can select it.
 */
export async function ensureProjectCodexAccount(props: {
  root: string
}): Promise<CodexAccount> {
  const identity = await projectIdentity({ root: props.root })
  const cached = projectAccountPromises.get(identity.projectPath)
  if (cached) return cached
  const promise = (async (): Promise<CodexAccount> => {
    const stored = await readStored()
    const existing = stored.find(
      (account) => account.projectPath === identity.projectPath,
    )
    if (existing) return publicAccount({ account: existing, owned: true })
    const id = randomUUID()
    const home = join(directory(), 'homes', id)
    await mkdir(home, { recursive: true, mode: 0o700 })
    const account: StoredAccount = {
      id,
      name: identity.projectName,
      home,
      projectPath: identity.projectPath,
      projectName: identity.projectName,
    }
    await writeStored([...stored, account])
    return publicAccount({ account, owned: true })
  })()
  projectAccountPromises.set(identity.projectPath, promise)
  promise.catch(() => projectAccountPromises.delete(identity.projectPath))
  return promise
}

export async function listCodexAccounts(props: { root: string }): Promise<{
  accounts: CodexAccount[]
}> {
  const identity = await projectIdentity({ root: props.root })
  const project = await ensureProjectCodexAccount({ root: props.root })
  const stored = await readStored()
  // An account whose project folder is gone (most often a deleted temporary
  // project) is hidden, not deleted: it returns when the folder does.
  const present = await Promise.all(
    stored.map(
      async (account) =>
        !account.projectPath ||
        account.projectPath === identity.projectPath ||
        (await stat(account.projectPath).then(
          () => true,
          () => false,
        )),
    ),
  )
  const accounts = stored
    .filter((_, index) => present[index])
    .map((account) =>
      publicAccount({
        account,
        owned: account.projectPath === identity.projectPath,
      }),
    )
  const projectAccount = accounts.find((account) => account.id === project.id)
  const owned = accounts.filter((account) => account.id !== project.id && account.owned)
  const shared = accounts.filter((account) => !account.owned)
  return {
    accounts: projectAccount ? [projectAccount, ...owned, ...shared] : accounts,
  }
}

export async function createCodexAccount(props: {
  root: string
  name: string
}): Promise<{ account: CodexAccount }> {
  const name = props.name.trim()
  if (!name || name.length > 40) throw new Error('Name the account with 1–40 characters.')
  const identity = await projectIdentity({ root: props.root })
  const id = randomUUID()
  const home = join(directory(), 'homes', id)
  await mkdir(home, { recursive: true, mode: 0o700 })
  const stored = await readStored()
  const account: StoredAccount = {
    id,
    name,
    home,
    projectPath: identity.projectPath,
    projectName: identity.projectName,
  }
  await writeStored([...stored, account])
  return { account: publicAccount({ account, owned: true }) }
}

export async function resolveCodexAccount(props: {
  root: string
  accountId: string | null | undefined
}): Promise<CodexAccount> {
  const project = await ensureProjectCodexAccount({ root: props.root })
  if (!props.accountId || props.accountId === project.id) return project
  const stored = await readStored()
  const match = stored.find((account) => account.id === props.accountId)
  if (!match) return project
  return publicAccount({
    account: match,
    owned: match.projectPath === project.projectPath,
  })
}

/**
 * Starts the interactive Codex sign-in for an isolated account. The CLI opens
 * the browser flow; the renderer polls the account status until it completes.
 */
export async function startCodexLogin(props: { home: string }): Promise<void> {
  const child = spawn(resolveCodexCommand(), ['login'], {
    env: { ...process.env, CODEX_HOME: props.home },
    detached: true,
    stdio: 'ignore',
  })
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('spawn', () => resolve())
  })
  child.unref()
}

export async function readCodexAccountStatus(props: { home: string }): Promise<{
  signedIn: boolean
  detail: string
}> {
  try {
    const result = await execFileAsync(resolveCodexCommand(), ['login', 'status'], {
      env: { ...process.env, CODEX_HOME: props.home },
      timeout: 4000,
    })
    const detail = `${result.stdout}\n${result.stderr}`.trim()
    return {
      signedIn: !/not logged in|logged out|no credentials/i.test(detail),
      detail,
    }
  } catch (error) {
    const failure = error as Error & { stdout?: string; stderr?: string }
    const detail = `${failure.stdout ?? ''}\n${failure.stderr ?? failure.message}`.trim()
    return { signedIn: false, detail: detail || 'Codex status unavailable.' }
  }
}
