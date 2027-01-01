import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'

export type PublishingCapability =
  | 'text'
  | 'markdown'
  | 'images'
  | 'video'
  | 'multiple-media'
  | 'threads'
  | 'articles'
  | 'drafts'
  | 'immediate'
  | 'native-scheduling'
  | 'verification'
  | 'update'
  | 'delete'
  | 'url'
  | 'identity'
  | 'rate-limits'
  | 'metrics'

export type PublishingAccount = {
  id: string
  destination: string
  externalId: string
  displayName: string
  username?: string
  profileUrl?: string
  /** `local`: a website repository on this machine that agents write posts into. */
  mode?: 'api' | 'browser' | 'local'
  /** A local account's repository folder. */
  path?: string
  /** A local website's collections from its `publishing.json`. */
  collections?: { id: string; route: string; types: string[] }[]
  /** True when a linked portfolio repository supports direct batched publishing. */
  directPublish?: boolean
  /** Destination channels this account posts to, such as Reddit subreddits (without `r/`). */
  channels?: string[]
  projectId?: string
  permissions: string[]
  capabilities: PublishingCapability[]
  expiresAt?: number
  checkedAt: number
  connected: boolean
}

export type PublishingMedia = {
  name: string
  fingerprint: string
  size: number
  alt?: string
}
export type PublishingPayload = {
  projectId: string
  contentId: string
  featureId?: string
  revision: string
  destination: string
  adapterVersion: number
  accountId?: string
  externalAccount?: string
  title: string
  description?: string
  /** The text each part publishes, already formatted for this destination. */
  text: string[]
  /**
   * The saved Markdown segments the text was formatted from: the whole body,
   * or the thread the user split it into. Execution re-checks these against
   * the entry, never the formatted text. Missing on payloads approved earlier.
   */
  segments?: string[]
  media: PublishingMedia[]
  options: Record<string, string | boolean>
  /**
   * Editorial metadata, present only for adapters that set
   * `includeEntryMetadata`, so other payloads and fingerprints are unchanged.
   */
  entry?: PublishingEntryMetadata
  scheduledAt?: string
  timeZone?: string
}
export type PublishingEntryMetadata = {
  category: 'posts'
  type: string
  tags: string[]
  relatedPosts: string[]
}
export type PublicationReceipt = {
  id?: string
  url?: string
  at: string
  verification: 'user-confirmed' | 'provider-confirmed' | 'verified'
  draft?: boolean
  /** Set once the provider confirmed this part was deleted remotely. */
  removedAt?: string
}
export type PreparedPublishingMedia = {
  name: string
  remoteId: string
  expiresAt: number
}
export type PublishingMediaInput = { info: PublishingMedia; bytes: Buffer }

export type PublishingOAuth = {
  authorizationUrl: string
  tokenUrl: string
  scopes: string[]
  mediaScopes?: string[]
  /** Extra authorization query parameters, such as Reddit's `duration=permanent`. */
  authorizationParams?: Record<string, string>
  /**
   * `basic` sends the public client ID with an empty secret as HTTP Basic
   * credentials on token requests, which some providers require.
   */
  clientAuthentication?: 'body' | 'basic'
  /** Headers every token request needs, such as a descriptive User-Agent. */
  tokenHeaders?: Record<string, string>
}
export type PublishingAdapter = {
  contractVersion: 1
  version: number
  id: string
  label: string
  capabilities: PublishingCapability[]
  manualUrl?: string
  /** Label for the account target the user enters when connecting, if any. */
  accountTarget?: string
  /**
   * `project` (default) limits target accounts to the current project, as for
   * a repository. `any` also allows personal accounts, as for a Mastodon server.
   */
  accountTargetScope?: 'project' | 'any'
  oauth?: PublishingOAuth
  options?: { id: string; label: string; type: 'text' | 'boolean' }[]
  /**
   * Adds the entry's category, type, tags, related posts and release identity
   * to the payload, for destinations that publish structured documents.
   */
  includeEntryMetadata?: boolean
  /**
   * Rewrites the saved Markdown segments into what this platform accepts, for
   * example plain text, one post, or a thread that fits a length limit. Runs
   * before validation, so the preview and approval cover the exact text sent.
   * Destinations that render Markdown leave it out.
   */
  formatText?: (props: { text: string[] }) => { text: string[]; warnings: string[] }
  validate: (props: {
    payload: PublishingPayload
    account?: PublishingAccount
    project: ActivityProject
    source: {
      path: string
      milestones: { kind: unknown; revision: unknown; source: unknown }[]
    }
  }) => Promise<{ errors: string[]; warnings: string[]; publicBaseUrl?: string }>
  connect?: (props: {
    token: string
    target?: string
    project: ActivityProject
  }) => Promise<{
    identity: Pick<
      PublishingAccount,
      | 'externalId'
      | 'displayName'
      | 'username'
      | 'profileUrl'
      | 'permissions'
      | 'capabilities'
      | 'expiresAt'
    >
  }>
  prepareMedia?: (props: {
    token: string
    account: PublishingAccount
    media: PublishingMediaInput
    signal: AbortSignal
  }) => Promise<{ prepared: PreparedPublishingMedia }>
  publish?: (props: {
    payload: PublishingPayload
    account: PublishingAccount
    token: string
    part: number
    previous: PublicationReceipt[]
    media: PublishingMediaInput[]
    prepared?: PreparedPublishingMedia[]
  }) => Promise<{ receipt: PublicationReceipt }>
  verify?: (props: {
    token: string
    account: PublishingAccount
    receipt: PublicationReceipt
    payload: PublishingPayload
  }) => Promise<{ verified: boolean }>
  /**
   * Replaces a single-part publication with a newly approved payload. Must be
   * idempotent: a failed or uncertain update is retried with the same payload.
   */
  update?: (props: {
    token: string
    account: PublishingAccount
    receipt: PublicationReceipt
    payload: PublishingPayload
    previous: PublishingPayload
  }) => Promise<{ receipt: PublicationReceipt }>
  /**
   * Deletes one published part. Must be idempotent: a part that is already
   * missing at the destination resolves with `{ removed: true }`.
   */
  remove?: (props: {
    token: string
    account: PublishingAccount
    receipt: PublicationReceipt
    payload: PublishingPayload
  }) => Promise<{ removed: true }>
}

export function publishingRegistry(props: { adapters: PublishingAdapter[] }) {
  const entries = new Map<string, PublishingAdapter>()
  props.adapters.forEach((adapter) => {
    if (
      adapter.contractVersion !== 1 ||
      !Number.isSafeInteger(adapter.version) ||
      adapter.version < 1 ||
      !/^[a-z][a-z0-9-]{0,79}$/.test(adapter.id) ||
      entries.has(adapter.id) ||
      Boolean(adapter.publish) !== adapter.capabilities.includes('immediate') ||
      Boolean(adapter.verify) !== adapter.capabilities.includes('verification') ||
      Boolean(adapter.connect) !== adapter.capabilities.includes('identity') ||
      Boolean(adapter.update) !== adapter.capabilities.includes('update') ||
      Boolean(adapter.remove) !== adapter.capabilities.includes('delete') ||
      ((adapter.publish || adapter.update || adapter.remove) && !adapter.connect)
    )
      throw new Error('Invalid or duplicate publishing adapter: ' + adapter.id)
    entries.set(adapter.id, adapter)
  })
  return { entries }
}

export class PublishingFailure extends Error {
  constructor(
    readonly kind: 'rejected' | 'retryable' | 'uncertain' | 'auth',
    message: string,
    readonly retryAt?: number,
  ) {
    super(message)
  }
}
