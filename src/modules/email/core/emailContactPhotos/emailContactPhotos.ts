import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import type { EmailContactPhotos } from '../../../../schemas/email.schema'
import { getValidGmailAccessToken } from '../../../personalConnections/core/gmailOAuth/gmailOAuth'
import { GMAIL_KEYCHAIN_ACCOUNT } from '../../../personalConnections/core/gmailKeychain/gmailKeychain'
import { type EmailStoredAccount } from '../../../personalConnections/core/gmailStore/gmailStore'
import { findEmailAccount } from '../emailAccounts/emailAccounts'
import { contactSearchFailure, PeopleApiError } from '../emailContacts/emailContacts'

const runExec = promisify(execFile)
const PEOPLE_API = 'https://people.googleapis.com/v1'
const PAGE_SIZE = 1000
const MAX_PAGES = 5
const DIRECTORY_TTL_MS = 15 * 60 * 1000
const PHOTO_CACHE_TTL_MS = 30 * 60 * 1000
const PHOTO_CACHE_LIMIT = 300
const MAX_PHOTO_BYTES = 2 * 1024 * 1024

const ALLOWED_PHOTO_HOSTS = /^(?:[a-z0-9-]+\.)?(?:googleusercontent\.com|ggpht\.com)$/i
const ALLOWED_IMAGE_TYPES = /^image\/(?:jpeg|jpg|png|webp|gif|avif)$/i

export type PeoplePhotoPerson = {
  emailAddresses?: { value?: string }[]
  photos?: {
    url?: string
    default?: boolean
    metadata?: { primary?: boolean }
  }[]
}

type PeopleConnectionsResponse = {
  connections?: PeoplePhotoPerson[]
  nextPageToken?: string
}

type OtherContactsListResponse = {
  otherContacts?: PeoplePhotoPerson[]
  nextPageToken?: string
}

type CachedDirectory = {
  photos: Map<string, string>
  fetchedAt: number
}

type CachedPhoto = {
  data: Buffer
  contentType: string
  fetchedAt: number
}

const directoryCache = new Map<string, CachedDirectory>()
const directoryInFlight = new Map<string, Promise<Map<string, string>>>()
const photoCache = new Map<string, CachedPhoto>()

/** Only fetches photos from trusted Google image CDNs over HTTPS. */
export function isAllowedContactPhotoUrl(props: { url: string }): { allowed: boolean } {
  try {
    const parsed = new URL(props.url)
    return {
      allowed: parsed.protocol === 'https:' && ALLOWED_PHOTO_HOSTS.test(parsed.hostname),
    }
  } catch {
    return { allowed: false }
  }
}

/** Picks the primary non-default photo URL from a People API person record. */
function pickPhotoUrl(props: { photos?: PeoplePhotoPerson['photos'] }): {
  url: string | null
} {
  const candidates = (props.photos ?? []).filter(
    (photo) =>
      !photo.default &&
      typeof photo.url === 'string' &&
      isAllowedContactPhotoUrl({ url: photo.url }).allowed,
  )
  const primary = candidates.find((photo) => photo.metadata?.primary)
  return { url: primary?.url ?? candidates[0]?.url ?? null }
}

/** Extracts lowercase email -> photo URL from People API records, keeping first hits. */
export function extractContactPhotos(props: {
  people: readonly PeoplePhotoPerson[]
  target?: Map<string, string>
}): { photos: Map<string, string> } {
  const photos = props.target ?? new Map<string, string>()
  props.people.forEach((person) => {
    const { url } = pickPhotoUrl({ photos: person.photos })
    if (!url) return
    ;(person.emailAddresses ?? []).forEach((address) => {
      const email = address.value?.trim().toLowerCase()
      if (!email || !email.includes('@') || photos.has(email)) return
      photos.set(email, url)
    })
  })
  return { photos }
}

async function oauthPeopleGet<T>(props: {
  accessToken: string
  path: string
}): Promise<{ data: T }> {
  const response = await fetch(`${PEOPLE_API}${props.path}`, {
    headers: { Authorization: `Bearer ${props.accessToken}` },
    signal: AbortSignal.timeout(12_000),
  })
  if (response.ok) return { data: (await response.json()) as T }
  throw new PeopleApiError({
    status: response.status,
    body: await response.text().catch(() => ''),
  })
}

async function fetchOauthDirectory(props: {
  account: EmailStoredAccount
}): Promise<{ photos: Map<string, string> }> {
  const keychainKey =
    props.account.id === 'default' ? GMAIL_KEYCHAIN_ACCOUNT : props.account.id
  const { accessToken } = await getValidGmailAccessToken({ account: keychainKey })
  const saved: PeoplePhotoPerson[] = []
  const other: PeoplePhotoPerson[] = []

  const loadConnections = async (pageToken?: string, page = 0): Promise<void> => {
    if (page >= MAX_PAGES) return
    const params = new URLSearchParams({
      personFields: 'emailAddresses,photos',
      pageSize: String(PAGE_SIZE),
      ...(pageToken ? { pageToken } : {}),
    })
    const { data } = await oauthPeopleGet<PeopleConnectionsResponse>({
      accessToken,
      path: `/people/me/connections?${params}`,
    })
    if (data.connections?.length) saved.push(...data.connections)
    if (data.nextPageToken) await loadConnections(data.nextPageToken, page + 1)
  }

  const loadOther = async (pageToken?: string, page = 0): Promise<void> => {
    if (page >= MAX_PAGES) return
    const params = new URLSearchParams({
      readMask: 'emailAddresses,photos',
      pageSize: String(PAGE_SIZE),
      ...(pageToken ? { pageToken } : {}),
    })
    const { data } = await oauthPeopleGet<OtherContactsListResponse>({
      accessToken,
      path: `/otherContacts?${params}`,
    })
    if (data.otherContacts?.length) other.push(...data.otherContacts)
    if (data.nextPageToken) await loadOther(data.nextPageToken, page + 1)
  }

  // The account's own profile photo; best effort, since contacts are the point.
  const loadSelf = async (): Promise<PeoplePhotoPerson[]> =>
    oauthPeopleGet<PeoplePhotoPerson>({
      accessToken,
      path: '/people/me?personFields=emailAddresses,photos',
    }).then(
      ({ data }) => [data],
      () => [],
    )

  const [self] = await Promise.all([loadSelf(), loadConnections(), loadOther()])
  const photos = new Map<string, string>()
  extractContactPhotos({ people: self, target: photos })
  extractContactPhotos({ people: saved, target: photos })
  extractContactPhotos({ people: other, target: photos })
  return { photos }
}

async function gwsPeopleList<T>(props: {
  account: EmailStoredAccount
  resource: string[]
  params: Record<string, unknown>
}): Promise<{ data: T }> {
  const { stdout } = await runExec(
    props.account.binaryPath || 'gws',
    ['people', ...props.resource, '--params', JSON.stringify(props.params)],
    { timeout: 15_000, maxBuffer: 8 * 1024 * 1024 },
  )
  const trimmed = stdout.trim()
  return { data: (trimmed ? JSON.parse(trimmed) : {}) as T }
}

async function fetchGwsDirectory(props: {
  account: EmailStoredAccount
}): Promise<{ photos: Map<string, string> }> {
  const [self, saved, other] = await Promise.all([
    gwsPeopleList<PeoplePhotoPerson>({
      account: props.account,
      resource: ['people', 'get'],
      params: { resourceName: 'people/me', personFields: 'emailAddresses,photos' },
    }).then(
      ({ data }) => [data],
      () => [],
    ),
    gwsPeopleList<PeopleConnectionsResponse>({
      account: props.account,
      resource: ['people', 'connections', 'list'],
      params: {
        resourceName: 'people/me',
        personFields: 'emailAddresses,photos',
        pageSize: PAGE_SIZE,
      },
    }),
    gwsPeopleList<OtherContactsListResponse>({
      account: props.account,
      resource: ['otherContacts', 'list'],
      params: {
        readMask: 'emailAddresses,photos',
        pageSize: PAGE_SIZE,
      },
    }),
  ])
  const photos = new Map<string, string>()
  extractContactPhotos({ people: self, target: photos })
  extractContactPhotos({ people: saved.data.connections ?? [], target: photos })
  extractContactPhotos({ people: other.data.otherContacts ?? [], target: photos })
  return { photos }
}

async function loadPhotoDirectory(props: {
  account: EmailStoredAccount
}): Promise<{ photos: Map<string, string> }> {
  const cacheKey = `${props.account.id}:${props.account.mode}`
  const cached = directoryCache.get(cacheKey)
  if (cached && Date.now() - cached.fetchedAt < DIRECTORY_TTL_MS) {
    return { photos: cached.photos }
  }
  const existing = directoryInFlight.get(cacheKey)
  if (existing) return { photos: await existing }

  const loader = (async () => {
    const result =
      props.account.mode === 'oauth'
        ? await fetchOauthDirectory({ account: props.account })
        : props.account.cli === 'gws'
          ? await fetchGwsDirectory({ account: props.account })
          : { photos: new Map<string, string>() }
    directoryCache.set(cacheKey, { photos: result.photos, fetchedAt: Date.now() })
    return result.photos
  })()

  directoryInFlight.set(cacheKey, loader)
  try {
    return { photos: await loader }
  } finally {
    directoryInFlight.delete(cacheKey)
  }
}

/** Lists all lowercase email addresses that have a real contact photo for `accountId`. */
export async function listEmailContactPhotos(props: {
  root: string
  accountId: string
}): Promise<EmailContactPhotos> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  if (account.mode !== 'oauth' && account.cli !== 'gws') {
    return { emails: [], status: 'unavailable' }
  }
  try {
    const { photos } = await loadPhotoDirectory({ account })
    return { emails: Array.from(photos.keys()), status: 'ok' }
  } catch (error) {
    return { emails: [], ...contactSearchFailure({ error }) }
  }
}

async function fetchAllowedPhoto(props: {
  url: string
  accessToken?: string
  hops?: number
}): Promise<{ response: Response | null }> {
  const hops = props.hops ?? 0
  if (hops > 2 || !isAllowedContactPhotoUrl({ url: props.url }).allowed) {
    return { response: null }
  }
  const response = await fetch(props.url, {
    ...(props.accessToken
      ? { headers: { Authorization: `Bearer ${props.accessToken}` } }
      : {}),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null)
  if (!response) return { response: null }
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location')
    if (!location) return { response: null }
    const nextUrl = new URL(location, props.url).toString()
    return fetchAllowedPhoto({
      url: nextUrl,
      ...(props.accessToken ? { accessToken: props.accessToken } : {}),
      hops: hops + 1,
    })
  }
  return { response }
}

async function downloadPhoto(props: {
  url: string
  accessToken?: string
}): Promise<{ photo: { data: Buffer; contentType: string } | null }> {
  let { response } = await fetchAllowedPhoto({
    url: props.url,
    ...(props.accessToken ? { accessToken: props.accessToken } : {}),
  })
  if ((!response || !response.ok) && props.accessToken) {
    response = (await fetchAllowedPhoto({ url: props.url })).response
  }
  if (!response || !response.ok) return { photo: null }

  const rawType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  if (!ALLOWED_IMAGE_TYPES.test(rawType)) return { photo: null }

  const contentLength = Number(response.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_PHOTO_BYTES) {
    return { photo: null }
  }

  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_PHOTO_BYTES) {
    return { photo: null }
  }
  return { photo: { data: buffer, contentType: rawType } }
}

function storePhotoCache(props: {
  url: string
  data: Buffer
  contentType: string
}): void {
  if (photoCache.size >= PHOTO_CACHE_LIMIT) {
    const oldest = photoCache.keys().next().value
    if (oldest) photoCache.delete(oldest)
  }
  photoCache.set(props.url, {
    data: props.data,
    contentType: props.contentType,
    fetchedAt: Date.now(),
  })
}

/** Downloads and caches the contact photo bytes for one email address. */
export async function getEmailContactPhoto(props: {
  root: string
  accountId: string
  email: string
}): Promise<{ photo: { data: Buffer; contentType: string } | null }> {
  const email = props.email.trim().toLowerCase()
  if (!email || !email.includes('@')) return { photo: null }

  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  if (account.mode !== 'oauth' && account.cli !== 'gws') return { photo: null }

  let url: string | undefined
  try {
    const { photos } = await loadPhotoDirectory({ account })
    url = photos.get(email)
  } catch {
    return { photo: null }
  }
  if (!url || !isAllowedContactPhotoUrl({ url }).allowed) return { photo: null }

  const cached = photoCache.get(url)
  if (cached && Date.now() - cached.fetchedAt < PHOTO_CACHE_TTL_MS) {
    return { photo: { data: cached.data, contentType: cached.contentType } }
  }

  let accessToken: string | undefined
  if (account.mode === 'oauth') {
    const keychainKey = account.id === 'default' ? GMAIL_KEYCHAIN_ACCOUNT : account.id
    accessToken = await getValidGmailAccessToken({ account: keychainKey })
      .then((res) => res.accessToken)
      .catch(() => undefined)
  }

  const { photo } = await downloadPhoto({
    url,
    ...(accessToken ? { accessToken } : {}),
  })
  if (photo) {
    storePhotoCache({ url, data: photo.data, contentType: photo.contentType })
  }
  return { photo }
}
