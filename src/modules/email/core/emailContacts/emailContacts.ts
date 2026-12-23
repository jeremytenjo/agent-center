import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import type {
  EmailContact,
  EmailContactSearch,
  EmailContactSearchStatus,
} from '../../../../schemas/email.schema'
import { getValidGmailAccessToken } from '../../../personalConnections/core/gmailOAuth/gmailOAuth'
import { GMAIL_KEYCHAIN_ACCOUNT } from '../../../personalConnections/core/gmailKeychain/gmailKeychain'
import { type EmailStoredAccount } from '../../../personalConnections/core/gmailStore/gmailStore'
import { findEmailAccount } from '../emailAccounts/emailAccounts'

const runExec = promisify(execFile)
const PEOPLE_API = 'https://people.googleapis.com/v1'
const READ_MASK = 'names,emailAddresses'
const MAX_QUERY_LENGTH = 100

/** A People API search result: `people:searchContacts` and `otherContacts:search` share it. */
export type PeopleSearchResponse = {
  results?: {
    person?: {
      names?: { displayName?: string }[]
      emailAddresses?: { value?: string }[]
    }
  }[]
}

/** The two contact sources a search reads, saved contacts first. */
type ContactSource = 'contacts' | 'other'

export class PeopleApiError extends Error {
  readonly status: number
  readonly body: string
  constructor(props: { status: number; body: string }) {
    super(`People API answered ${props.status}: ${props.body.slice(0, 240)}`)
    this.status = props.status
    this.body = props.body
  }
}

/** Flattens People API results into one entry per address. */
export function toEmailContacts(props: { response: PeopleSearchResponse }): {
  contacts: EmailContact[]
} {
  const contacts: EmailContact[] = []
  for (const result of props.response.results ?? []) {
    const name = result.person?.names?.[0]?.displayName?.trim() ?? ''
    for (const address of result.person?.emailAddresses ?? []) {
      const email = address.value?.trim().toLowerCase()
      if (!email || !email.includes('@')) continue
      contacts.push({ email, name: name.toLowerCase() === email ? '' : name })
    }
  }
  return { contacts }
}

/** Merges contact lists in order, keeping the first entry for each address. */
export function mergeEmailContacts(props: {
  lists: readonly (readonly EmailContact[])[]
  excludeEmails?: readonly string[]
  limit: number
}): { contacts: EmailContact[] } {
  const seen = new Set((props.excludeEmails ?? []).map((item) => item.toLowerCase()))
  const contacts: EmailContact[] = []
  for (const list of props.lists) {
    for (const contact of list) {
      if (seen.has(contact.email)) continue
      seen.add(contact.email)
      contacts.push(contact)
    }
  }
  return { contacts: contacts.slice(0, props.limit) }
}

/** Maps a failed People API call to what the person can do about it. */
export function contactSearchFailure(props: { error: unknown }): {
  status: EmailContactSearchStatus
} {
  if (props.error instanceof PeopleApiError && props.error.status === 403) {
    if (/SERVICE_DISABLED|has not been used|is disabled/i.test(props.error.body))
      return { status: 'enable-api' }
    if (
      /insufficient|ACCESS_TOKEN_SCOPE_INSUFFICIENT|PERMISSION_DENIED/i.test(
        props.error.body,
      )
    )
      return { status: 'reconnect' }
  }
  return { status: 'unavailable' }
}

const searchPath = (props: { source: ContactSource }): string =>
  props.source === 'contacts' ? '/people:searchContacts' : '/otherContacts:search'

async function oauthSearch(props: {
  account: EmailStoredAccount
  source: ContactSource
  query: string
  pageSize: number
}): Promise<PeopleSearchResponse> {
  const keychainKey =
    props.account.id === 'default' ? GMAIL_KEYCHAIN_ACCOUNT : props.account.id
  const { accessToken } = await getValidGmailAccessToken({ account: keychainKey })
  const params = new URLSearchParams({
    query: props.query,
    readMask: READ_MASK,
    pageSize: String(props.pageSize),
  })
  const response = await fetch(`${PEOPLE_API}${searchPath(props)}?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (response.ok) return (await response.json()) as PeopleSearchResponse
  throw new PeopleApiError({
    status: response.status,
    body: await response.text().catch(() => ''),
  })
}

async function gwsSearch(props: {
  account: EmailStoredAccount
  source: ContactSource
  query: string
  pageSize: number
}): Promise<PeopleSearchResponse> {
  const resource =
    props.source === 'contacts'
      ? ['people', 'searchContacts']
      : ['otherContacts', 'search']
  const { stdout } = await runExec(
    props.account.binaryPath || 'gws',
    [
      'people',
      ...resource,
      '--params',
      JSON.stringify({
        query: props.query,
        readMask: READ_MASK,
        pageSize: props.pageSize,
      }),
    ],
    { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
  )
  const trimmed = stdout.trim()
  return trimmed ? (JSON.parse(trimmed) as PeopleSearchResponse) : {}
}

/**
 * The People API answers searches from a cache that an empty query fills, so
 * each account sends one warmup per process before its first search.
 */
const warmedUp = new Map<string, Promise<void>>()

/**
 * Searches the account's Google contacts and "other contacts" (people Google
 * saved from past mail) for addresses matching `query`, saved contacts first.
 */
export async function searchEmailContacts(props: {
  root: string
  accountId: string
  query: string
  limit?: number
}): Promise<EmailContactSearch> {
  const query = props.query.trim().slice(0, MAX_QUERY_LENGTH)
  const limit = Math.min(Math.max(props.limit ?? 8, 1), 20)
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const search =
    account.mode === 'oauth' ? oauthSearch : account.cli === 'gws' ? gwsSearch : null
  if (!search) return { contacts: [], status: 'unavailable' }
  if (!query) return { contacts: [], status: 'ok' }
  try {
    const warmupKey = `${account.id}:${account.mode}`
    let warmup = warmedUp.get(warmupKey)
    if (!warmup) {
      warmup = Promise.all(
        (['contacts', 'other'] as const).map((source) =>
          search({ account, source, query: '', pageSize: 1 }),
        ),
      ).then(() => undefined)
      warmedUp.set(warmupKey, warmup)
      warmup.catch(() => warmedUp.delete(warmupKey))
    }
    await warmup
    const [saved, other] = await Promise.all(
      (['contacts', 'other'] as const).map((source) =>
        search({ account, source, query, pageSize: limit }),
      ),
    )
    return {
      ...mergeEmailContacts({
        lists: [
          toEmailContacts({ response: saved ?? {} }).contacts,
          toEmailContacts({ response: other ?? {} }).contacts,
        ],
        ...(account.email ? { excludeEmails: [account.email] } : {}),
        limit,
      }),
      status: 'ok',
    }
  } catch (error) {
    return { contacts: [], ...contactSearchFailure({ error }) }
  }
}
