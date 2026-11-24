import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** The machine account keeps the home the server started with. */
const machineHome = process.env.CODEX_HOME ?? join(homedir(), '.codex')

export type CodexAccount = {
  id: string
  name: string
  home: string
  machine: boolean
}

type StoredAccounts = {
  schemaVersion: 1
  accounts: { id: string; name: string; home: string }[]
}

const directory = (): string =>
  process.env.AGENT_CENTER_CODEX_ACCOUNTS ??
  join(homedir(), '.agent-center', 'codex-accounts')
const accountsFile = (): string => join(directory(), 'accounts.json')

export function machineCodexAccount(): CodexAccount {
  return {
    id: 'machine',
    name: 'This Mac',
    home: machineHome,
    machine: true,
  }
}

function validAccount(value: unknown): value is StoredAccounts['accounts'][number] {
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

async function readStored(): Promise<StoredAccounts['accounts']> {
  try {
    const value: unknown = JSON.parse(await readFile(accountsFile(), 'utf8'))
    const accounts = (value as { accounts?: unknown })?.accounts
    return Array.isArray(accounts) ? accounts.filter(validAccount) : []
  } catch {
    return []
  }
}

async function writeStored(accounts: StoredAccounts['accounts']): Promise<void> {
  await mkdir(directory(), { recursive: true, mode: 0o700 })
  await chmod(directory(), 0o700).catch(() => undefined)
  const target = accountsFile()
  await writeFile(
    target,
    `${JSON.stringify({ schemaVersion: 1, accounts } satisfies StoredAccounts, null, 2)}\n`,
    { mode: 0o600 },
  )
}

export async function listCodexAccounts(): Promise<{ accounts: CodexAccount[] }> {
  const stored = await readStored()
  return {
    accounts: [
      machineCodexAccount(),
      ...stored.map((account) => ({ ...account, machine: false })),
    ],
  }
}

export async function createCodexAccount(props: { name: string }): Promise<{
  account: CodexAccount
}> {
  const name = props.name.trim()
  if (!name || name.length > 40) throw new Error('Name the account with 1–40 characters.')
  const id = randomUUID()
  const home = join(directory(), 'homes', id)
  await mkdir(home, { recursive: true, mode: 0o700 })
  const stored = await readStored()
  const account = { id, name, home }
  await writeStored([...stored, account])
  return { account: { ...account, machine: false } }
}

export async function resolveCodexAccount(props: {
  accountId: string | null | undefined
}): Promise<CodexAccount> {
  if (!props.accountId || props.accountId === 'machine') return machineCodexAccount()
  const { accounts } = await listCodexAccounts()
  return (
    accounts.find((account) => account.id === props.accountId) ?? machineCodexAccount()
  )
}

/** Points Codex at the project's account home for every later CLI run. */
export async function applyCodexAccountEnv(props: {
  accountId: string | null | undefined
}): Promise<void> {
  const account = await resolveCodexAccount({ accountId: props.accountId })
  process.env.CODEX_HOME = account.home
}

export async function readCodexAccountStatus(props: { home: string }): Promise<{
  signedIn: boolean
  detail: string
}> {
  try {
    const result = await execFileAsync('codex', ['login', 'status'], {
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
