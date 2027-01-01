import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'

import { projectDataDirectory } from '../../../../../core/storage/projectDataDirectory/projectDataDirectory'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import {
  PublishingFailure,
  type PublishingAccount,
  type PublishingAdapter,
} from '../publishingAdapters/publishingAdapters'

import {
  readPublishingCredential,
  writePublishingCredential,
  type CredentialReader,
} from '../publishingCredentials/publishingCredentials'
import { exchangePublishingOAuth } from '../publishingOAuth/publishingOAuth'
import { PORTFOLIO_DESTINATION, type PortfolioSite } from '../portfolioSite/portfolioSite'
import {
  accountHandle,
  adoptCommittedAccounts,
  writeCommittedAccounts,
} from '../committedAccounts/committedAccounts'
import {
  availableInProject,
  projectAccountChoices,
} from '../projectAccountChoices/projectAccountChoices'
import {
  normalizeChannels,
  upgradeBrowserMatch,
} from './utils/publishingAccountHelpers/publishingAccountHelpers'

export function publishingAccounts(props: {
  project: ActivityProject
  readCredential?: CredentialReader
}) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const read = props.readCredential ?? readPublishingCredential
  const projectId = props.project.projectId
  const { list, find } = accountQueries({ database, projectId })
  const usableCredential = createCredentialReader({ database, read })
  const { connect, credentials } = adapterConnections({
    database,
    projectId,
    find,
    usableCredential,
  })
  const { connectBrowser, connectPortfolio, updateChannels } = localConnections({
    database,
    projectId,
    find,
  })
  function disconnect(props: { id: string }) {
    find({ id: props.id, active: true, anyPersonal: true })
    const { changes } = database
      .prepare(
        'UPDATE publishing_accounts SET connected = 0 WHERE id = ? AND connected = 1',
      )
      .run(props.id)
    return { disconnected: Boolean(changes) }
  }
  const { selectForProject, removeFromProject } = projectAccountChoices({
    database,
    projectId,
    findAny: (id) => find({ id, active: true, anyPersonal: true }),
    disconnect,
  })
  const { repositoryRoot } = props.project
  const committed = { database, projectId, repositoryRoot }
  /** Every change to the project's accounts rewrites its committed `content/accounts.json`. */
  const recording =
    <A extends unknown[], R>(change: (...args: A) => R) =>
    (...args: A): R => {
      const result = change(...args)
      // The global settings root lives in app data and has no committed files.
      const inApp =
        projectDataDirectory({ root: repositoryRoot }) ===
        join(resolve(repositoryRoot), '.agent-center')
      const record = () =>
        inApp ||
        writeCommittedAccounts({
          repositoryRoot,
          accounts: list()
            .accounts.filter((account) => account.connected)
            .map((account) => ({
              destination: account.destination,
              handle: accountHandle(account),
            })),
        })
      if (result instanceof Promise) return result.then((value) => (record(), value)) as R
      record()
      return result
    }
  return {
    list: (options?: Parameters<typeof list>[0]) => {
      adoptCommittedAccounts(committed)
      return list(options)
    },
    find,
    connect: recording(connect),
    connectBrowser: recording(connectBrowser),
    connectPortfolio: recording(connectPortfolio),
    updateChannels,
    credentials,
    disconnect: recording(disconnect),
    selectForProject: recording(selectForProject),
    removeFromProject: recording(removeFromProject),
  }
}

type AccountDatabase = ReturnType<typeof getDatabase>['database']
type AccountStore = {
  database: AccountDatabase
  projectId: string
  find: ReturnType<typeof accountQueries>['find']
}

function createCredentialReader({
  database,
  read,
}: {
  database: AccountDatabase
  read: CredentialReader
}) {
  async function usableCredential(props: {
    adapter: PublishingAdapter
    reference: string
  }) {
    const { credential } = await read({
      destination: props.adapter.id,
      reference: props.reference,
    })
    if (!credential.expiresAt || credential.expiresAt > Date.now() + 30_000)
      return { credential }
    if (!props.adapter.oauth || !credential.clientId || !credential.refreshToken)
      throw new PublishingFailure(
        'auth',
        'The publishing credential expired. Reauthorize it in Keychain.',
      )
    const lease = randomUUID()
    const destination = props.adapter.id
    const held = database
      .prepare(`
      INSERT INTO publishing_refresh_leases(destination, reference, claim, expires_at)
      VALUES (?, ?, ?, ?) ON CONFLICT(destination, reference) DO UPDATE
      SET claim = excluded.claim, expires_at = excluded.expires_at
      WHERE publishing_refresh_leases.expires_at < ?
    `)
      .run(destination, props.reference, lease, Date.now() + 60_000, Date.now())
    if (!held.changes)
      throw new PublishingFailure(
        'retryable',
        'This account is being refreshed by another worker.',
      )
    try {
      const { credential: latest } = await read({
        destination,
        reference: props.reference,
      })
      if (!latest.expiresAt || latest.expiresAt > Date.now() + 30_000)
        return { credential: latest }
      if (!latest.clientId || !latest.refreshToken)
        throw new PublishingFailure(
          'auth',
          'The publishing credential requires reauthorization.',
        )
      const refreshed = await exchangePublishingOAuth({
        config: props.adapter.oauth,
        clientId: latest.clientId,
        refreshToken: latest.refreshToken,
        previousScopes: latest.scopes,
      })
      await writePublishingCredential({
        destination,
        reference: props.reference,
        credential: refreshed.credential,
      })
      return refreshed
    } finally {
      database
        .prepare(
          'DELETE FROM publishing_refresh_leases WHERE destination = ? AND reference = ? AND claim = ?',
        )
        .run(destination, props.reference, lease)
    }
  }
  return usableCredential
}
function adapterConnections({
  database,
  projectId,
  find,
  usableCredential,
}: AccountStore & { usableCredential: ReturnType<typeof createCredentialReader> }) {
  async function connect(props: {
    adapter: PublishingAdapter
    reference: string
    project: ActivityProject
    target?: string
    ownership: 'personal' | 'project'
  }) {
    if (!props.adapter.connect)
      throw new PublishingFailure('rejected', 'This destination uses manual publication.')
    if (
      props.adapter.accountTarget &&
      props.adapter.accountTargetScope !== 'any' &&
      props.ownership !== 'project'
    )
      throw new PublishingFailure(
        'rejected',
        'Connect this repository destination as a project account.',
      )
    const { credential } = await usableCredential({
      adapter: props.adapter,
      reference: props.reference,
    })
    const { identity } = await props.adapter.connect({
      token: credential.accessToken,
      target: props.target,
      project: props.project,
    })
    const metadata = {
      ...identity,
      mode: 'api' as const,
      permissions: [...new Set([...identity.permissions, ...(credential.scopes ?? [])])],
      expiresAt: credential.expiresAt ?? identity.expiresAt,
      checkedAt: Date.now(),
    }
    const owner = props.ownership === 'project' ? projectId : null
    const { result } = runTransaction({
      database,
      run: () => {
        const existing = database
          .prepare(`
          SELECT id FROM publishing_accounts
          WHERE destination = ? AND external_id = ? AND project_id IS ? AND connected = 1
        `)
          .get(props.adapter.id, identity.externalId, owner)
        if (existing) {
          const id = String(existing.id)
          database
            .prepare(
              'UPDATE publishing_accounts SET reference = ?, metadata = ? WHERE id = ?',
            )
            .run(props.reference, JSON.stringify(metadata), id)
          return find({ id, anyPersonal: true })
        }
        const upgraded = upgradeBrowserMatch({
          database,
          destination: props.adapter.id,
          username: identity.username,
          owner,
          externalId: identity.externalId,
          reference: props.reference,
          metadata,
        })
        if (upgraded.id) return find({ id: upgraded.id, anyPersonal: true })
        const id = randomUUID()
        database
          .prepare(`
          INSERT INTO publishing_accounts(id, destination, external_id, project_id, reference, metadata)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
          .run(
            id,
            props.adapter.id,
            identity.externalId,
            owner,
            props.reference,
            JSON.stringify(metadata),
          )
        return find({ id, anyPersonal: true })
      },
    })
    return { account: result.account }
  }
  async function credentials(props: {
    id: string
    adapter: PublishingAdapter
    project: ActivityProject
    anyPersonal?: boolean
  }) {
    const { row, account } = find({
      id: props.id,
      active: true,
      anyPersonal: props.anyPersonal,
    })
    if (account.destination !== props.adapter.id || !props.adapter.connect)
      throw new PublishingFailure('auth', 'The account does not support this adapter.')
    const { credential } = await usableCredential({
      adapter: props.adapter,
      reference: row.reference,
    })
    const { identity } = await props.adapter.connect({
      token: credential.accessToken,
      target: props.adapter.accountTarget ? account.externalId : undefined,
      project: props.project,
    })
    if (identity.externalId !== account.externalId)
      throw new PublishingFailure(
        'auth',
        'The credential now belongs to a different account.',
      )
    const metadata = {
      ...identity,
      permissions: [...new Set([...identity.permissions, ...(credential.scopes ?? [])])],
      expiresAt: credential.expiresAt ?? identity.expiresAt,
      checkedAt: Date.now(),
    }
    if (
      !database
        .prepare(
          'UPDATE publishing_accounts SET metadata = ? WHERE id = ? AND reference = ? AND connected = 1',
        )
        .run(JSON.stringify(metadata), props.id, row.reference).changes
    )
      throw new PublishingFailure(
        'auth',
        'The publishing account disconnected or its credential changed.',
      )
    return {
      account: find({ id: props.id, anyPersonal: props.anyPersonal }).account,
      token: credential.accessToken,
    }
  }
  return { connect, credentials }
}
function localConnections({ database, projectId, find }: AccountStore) {
  function connectBrowser(props: {
    destination: string
    username: string
    displayName?: string
    profileUrl?: string
    channels?: string[]
    ownership: 'personal' | 'project'
  }) {
    const cleanUsername = props.username.trim().replace(/^@+/, '')
    if (!cleanUsername)
      throw new PublishingFailure('rejected', 'Enter a username or handle.')
    const channels = normalizeChannels(props.channels)
    const externalId = 'browser:' + cleanUsername.toLowerCase()
    const reference = 'browser:' + props.destination + ':' + cleanUsername.toLowerCase()
    const metadata = {
      externalId,
      displayName: props.displayName?.trim() || '@' + cleanUsername,
      username: cleanUsername,
      ...(props.profileUrl ? { profileUrl: props.profileUrl } : {}),
      ...(channels.length ? { channels } : {}),
      mode: 'browser' as const,
      permissions: ['browser'],
      capabilities: [
        'text',
        'images',
        'video',
        'multiple-media',
        'immediate',
        'url',
        'identity',
      ],
      checkedAt: Date.now(),
    }
    const owner = props.ownership === 'project' ? projectId : null
    const { result } = runTransaction({
      database,
      run: () => {
        const existing = database
          .prepare(`
          SELECT id FROM publishing_accounts
          WHERE destination = ? AND external_id = ? AND project_id IS ? AND connected = 1
        `)
          .get(props.destination, externalId, owner)
        if (existing) {
          const id = String(existing.id)
          database
            .prepare(
              'UPDATE publishing_accounts SET reference = ?, metadata = ? WHERE id = ?',
            )
            .run(reference, JSON.stringify(metadata), id)
          return find({ id, anyPersonal: true })
        }
        const id = randomUUID()
        database
          .prepare(`
          INSERT INTO publishing_accounts(id, destination, external_id, project_id, reference, metadata)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
          .run(
            id,
            props.destination,
            externalId,
            owner,
            reference,
            JSON.stringify(metadata),
          )
        return find({ id, anyPersonal: true })
      },
    })
    return { account: result.account }
  }
  /**
   * Links a portfolio website: a local repository that agents write posts
   * into. A personal portfolio serves every project; a project's own replaces
   * it in that project. Linking another folder replaces the current one in the
   * same scope, so each scope has at most one portfolio.
   */
  function connectPortfolio(props: {
    site: PortfolioSite
    ownership?: 'personal' | 'project'
  }) {
    const site = props.site
    const owner = props.ownership === 'project' ? projectId : null
    const externalId = 'portfolio:' + site.path
    const metadata = {
      externalId,
      displayName: new URL(site.siteUrl).host,
      profileUrl: site.siteUrl,
      path: site.path,
      collections: site.collections,
      directPublish: site.directPublish,
      mode: 'local' as const,
      permissions: ['local'],
      capabilities: ['text', 'images', 'video', 'multiple-media', 'immediate', 'url'],
      checkedAt: Date.now(),
    }
    const { result } = runTransaction({
      database,
      run: () => {
        database
          .prepare(`
          UPDATE publishing_accounts SET connected = 0
          WHERE destination = ? AND project_id IS ? AND external_id != ? AND connected = 1
        `)
          .run(PORTFOLIO_DESTINATION, owner, externalId)
        const existing = database
          .prepare(`
          SELECT id FROM publishing_accounts
          WHERE destination = ? AND external_id = ? AND project_id IS ? AND connected = 1
        `)
          .get(PORTFOLIO_DESTINATION, externalId, owner)
        if (existing) {
          const id = String(existing.id)
          database
            .prepare('UPDATE publishing_accounts SET metadata = ? WHERE id = ?')
            .run(JSON.stringify(metadata), id)
          return find({ id, anyPersonal: true })
        }
        const id = randomUUID()
        database
          .prepare(`
          INSERT INTO publishing_accounts(id, destination, external_id, project_id, reference, metadata)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
          .run(
            id,
            PORTFOLIO_DESTINATION,
            externalId,
            owner,
            externalId,
            JSON.stringify(metadata),
          )
        return find({ id, anyPersonal: true })
      },
    })
    return { account: result.account }
  }
  function updateChannels(props: { id: string; channels: string[] }) {
    const { row } = find({ id: props.id, active: true, anyPersonal: true })
    const metadata = JSON.parse(row.metadata) as Record<string, unknown>
    const channels = normalizeChannels(props.channels)
    const next = { ...metadata }
    if (channels.length) next.channels = channels
    else delete next.channels
    database
      .prepare('UPDATE publishing_accounts SET metadata = ? WHERE id = ?')
      .run(JSON.stringify(next), row.id)
    return find({ id: row.id, anyPersonal: true })
  }
  return { connectBrowser, connectPortfolio, updateChannels }
}

function accountQueries({
  database,
  projectId,
}: {
  database: AccountDatabase
  projectId: string
}) {
  type AccountRow = {
    id: string
    external_id: string
    destination: string
    metadata: string
    project_id: string | null
    connected: number
    reference: string
  }

  function view(props: { row: AccountRow }) {
    const row = props.row
    const account: PublishingAccount = {
      ...JSON.parse(row.metadata),
      id: row.id,
      destination: row.destination,
      externalId: row.external_id,
      projectId: row.project_id ?? undefined,
      connected: Boolean(row.connected),
    }
    return { account }
  }
  /**
   * `anyPersonal` also finds personal accounts this project has not selected,
   * for account management; publishing uses only what the project may use.
   */
  function find(props: { id: string; active?: boolean; anyPersonal?: boolean }) {
    const row = database
      .prepare(`
      SELECT * FROM publishing_accounts WHERE id = ? AND (project_id IS NULL OR project_id = ?)
        AND (? = 0 OR connected = 1) AND (? = 1 OR ${availableInProject})
    `)
      .get(
        props.id,
        projectId,
        props.active ? 1 : 0,
        props.anyPersonal ? 1 : 0,
        projectId,
        projectId,
        projectId,
      ) as AccountRow | undefined
    if (!row)
      throw new PublishingFailure(
        'auth',
        'The selected publishing account is unavailable in this project.',
      )
    return { row, ...view({ row }) }
  }
  /** The accounts this project may use, or with `anyPersonal` every personal one too. */
  function list(props: { anyPersonal?: boolean } = {}) {
    const rows = database
      .prepare(`
      SELECT * FROM publishing_accounts WHERE (project_id IS NULL OR project_id = ?)
        AND (? = 1 OR ${availableInProject})
      ORDER BY connected DESC, id LIMIT 100
    `)
      .all(
        projectId,
        props.anyPersonal ? 1 : 0,
        projectId,
        projectId,
        projectId,
      ) as AccountRow[]
    return { accounts: rows.map((row) => view({ row }).account) }
  }
  return { list, find }
}
