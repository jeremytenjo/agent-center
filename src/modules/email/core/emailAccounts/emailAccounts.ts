import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type { EmailAccount, EmailCliKind } from '../../../../schemas/email.schema'
import {
  deleteGmailTokens,
  GMAIL_KEYCHAIN_ACCOUNT,
} from '../../../personalConnections/core/gmailKeychain/gmailKeychain'
import {
  detectLocalGmailClis,
  readPersonalConnections,
  writePersonalConnections,
  type DetectedGmailCli,
  type EmailStoredAccount,
  type GmailConnectionMeta,
} from '../../../personalConnections/core/gmailStore/gmailStore'

const LEGACY_ACCOUNT_ID = 'default'

function slugifyId(props: { value: string }): { id: string } {
  const cleaned = props.value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return { id: cleaned || 'account' }
}

function legacyToStored(props: { gmail: GmailConnectionMeta }): {
  account: EmailStoredAccount
} {
  if (props.gmail.mode === 'cli') {
    return {
      account: {
        id: LEGACY_ACCOUNT_ID,
        label: props.gmail.account || `${props.gmail.cli} (local CLI)`,
        ...(props.gmail.account ? { email: props.gmail.account } : {}),
        mode: 'cli',
        cli: props.gmail.cli,
        ...(props.gmail.binaryPath ? { binaryPath: props.gmail.binaryPath } : {}),
        connectedAt: props.gmail.connectedAt,
      },
    }
  }
  return {
    account: {
      id: LEGACY_ACCOUNT_ID,
      label: props.gmail.email,
      email: props.gmail.email,
      mode: 'oauth',
      clientId: props.gmail.clientId,
      connectedAt: props.gmail.connectedAt,
    },
  }
}

function toPublicAccount(props: { stored: EmailStoredAccount }): {
  account: EmailAccount
} {
  return {
    account: {
      id: props.stored.id,
      label: props.stored.label,
      ...(props.stored.email ? { email: props.stored.email } : {}),
      mode: props.stored.mode,
      ...(props.stored.cli ? { cli: props.stored.cli } : {}),
      ...(props.stored.binaryPath ? { binaryPath: props.stored.binaryPath } : {}),
      connectedAt: props.stored.connectedAt,
    },
  }
}

async function readAllStoredAccounts(props: { root: string }): Promise<{
  accounts: EmailStoredAccount[]
}> {
  const { connections } = await readPersonalConnections({ root: props.root })
  const list = [...(connections.emailAccounts ?? [])]
  if (connections.gmail) {
    const { account: legacy } = legacyToStored({ gmail: connections.gmail })
    const alreadyPresent = list.some(
      (item) =>
        item.id === legacy.id ||
        (legacy.email && item.email && item.email === legacy.email) ||
        (legacy.mode === 'cli' &&
          item.mode === 'cli' &&
          item.cli === legacy.cli &&
          item.email === legacy.email),
    )
    if (!alreadyPresent) list.unshift(legacy)
  }
  return { accounts: list }
}

/** Lists all connected email accounts (including any legacy Personal Assistant Gmail). */
export async function listEmailAccounts(props: { root: string }): Promise<{
  accounts: EmailAccount[]
  detectedClis: DetectedGmailCli[]
}> {
  const [{ accounts }, { clis }] = await Promise.all([
    readAllStoredAccounts({ root: props.root }),
    Promise.resolve(detectLocalGmailClis()),
  ])
  return {
    accounts: accounts.map((stored) => toPublicAccount({ stored }).account),
    detectedClis: clis,
  }
}

/** Resolves a connected email account by id, throwing notFound if missing. */
export async function findEmailAccount(props: {
  root: string
  accountId: string
}): Promise<{ account: EmailStoredAccount }> {
  const { accounts } = await readAllStoredAccounts({ root: props.root })
  const found = accounts.find((item) => item.id === props.accountId)
  if (!found)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: `Email account "${props.accountId}" is not connected.`,
    })
  return { account: found }
}

/** Connects a local Gmail CLI account (gws, gog, gmail, or antigravity). */
export async function connectEmailCliAccount(props: {
  root: string
  cli: EmailCliKind
  account?: string
  label?: string
}): Promise<{ account: EmailAccount }> {
  const { clis } = detectLocalGmailClis()
  const detected = clis.find((item) => item.cli === props.cli)
  const email = props.account?.trim() || undefined
  const label = props.label?.trim() || email || detected?.label || `${props.cli} CLI`
  const { id } = slugifyId({ value: `${props.cli}-${email ?? label}` })
  const stored: EmailStoredAccount = {
    id,
    label,
    ...(email ? { email } : {}),
    mode: 'cli',
    cli: props.cli,
    ...(detected?.binaryPath ? { binaryPath: detected.binaryPath } : {}),
    connectedAt: new Date().toISOString(),
  }
  const { connections } = await readPersonalConnections({ root: props.root })
  const existing = (connections.emailAccounts ?? []).filter((item) => item.id !== id)
  const nextAccounts = [...existing, stored]
  const nextGmail: GmailConnectionMeta | undefined = connections.gmail ?? {
    mode: 'cli',
    cli: props.cli,
    ...(detected?.binaryPath ? { binaryPath: detected.binaryPath } : {}),
    ...(email ? { account: email } : {}),
    connectedAt: stored.connectedAt,
  }
  await writePersonalConnections({
    root: props.root,
    connections: {
      ...connections,
      gmail: nextGmail,
      emailAccounts: nextAccounts,
    },
  })
  return toPublicAccount({ stored })
}

/** Disconnects an email account and cleans up any Keychain tokens it owned. */
export async function disconnectEmailAccount(props: {
  root: string
  id: string
}): Promise<{ disconnected: true }> {
  const { connections } = await readPersonalConnections({ root: props.root })
  const nextAccounts = (connections.emailAccounts ?? []).filter(
    (item) => item.id !== props.id,
  )
  const removingLegacy = props.id === LEGACY_ACCOUNT_ID
  if (removingLegacy) {
    await deleteGmailTokens({ account: GMAIL_KEYCHAIN_ACCOUNT }).catch(() => undefined)
  } else {
    await deleteGmailTokens({ account: props.id }).catch(() => undefined)
  }
  const { gmail: _oldGmail, ...rest } = connections
  await writePersonalConnections({
    root: props.root,
    connections: {
      ...rest,
      ...(removingLegacy ? {} : connections.gmail ? { gmail: connections.gmail } : {}),
      emailAccounts: nextAccounts,
    },
  })
  return { disconnected: true }
}
