import type { ContentMetadata } from '../../../schemas/content.schema'
import type { ActivityProject } from '../../activity/projectActivity/projectActivity'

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
  text: string[]
  media: PublishingMedia[]
  options: Record<string, string | boolean>
  scheduledAt?: string
  timeZone?: string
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
}
export type PublishingAdapter = {
  contractVersion: 1
  version: number
  id: string
  label: string
  capabilities: PublishingCapability[]
  manualUrl?: string
  accountTarget?: string
  oauth?: PublishingOAuth
  options?: { id: string; label: string; type: 'text' | 'boolean' }[]
  validate: (props: {
    payload: PublishingPayload
    account?: PublishingAccount
    project: ActivityProject
    source: {
      path: string
      release?: ContentMetadata['release']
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
