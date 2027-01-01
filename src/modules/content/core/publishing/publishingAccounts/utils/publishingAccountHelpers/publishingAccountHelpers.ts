import type { getDatabase } from '../../../../../../../core/database/databaseConnection/databaseConnection'

type AccountDatabase = ReturnType<typeof getDatabase>['database']

/** Normalizes destination channel names (such as Reddit subreddits without `r/`). */
export function normalizeChannels(values?: string[]): string[] {
  if (!values?.length) return []
  return [
    ...new Set(
      values
        .map((item) =>
          item
            .trim()
            .replace(/^\/?r\//i, '')
            .replace(/\/+$/, ''),
        )
        .filter(Boolean),
    ),
  ]
}

/**
 * Upgrades an existing computer-use account for the same handle in place so
 * projects that selected it automatically switch to the fast API path and keep
 * their configured channels.
 */
export function upgradeBrowserMatch(props: {
  database: AccountDatabase
  destination: string
  username?: string
  owner: string | null
  externalId: string
  reference: string
  metadata: Record<string, unknown>
}): { id?: string } {
  if (!props.username) return {}
  const browserExternalId =
    'browser:' + props.username.trim().replace(/^@+/, '').toLowerCase()
  const match = props.database
    .prepare(`
    SELECT id, metadata FROM publishing_accounts
    WHERE destination = ? AND external_id = ? AND project_id IS ? AND connected = 1
  `)
    .get(props.destination, browserExternalId, props.owner) as
    | { id: string; metadata: string }
    | undefined
  if (!match) return {}
  const prior = JSON.parse(match.metadata) as { channels?: string[] }
  const merged = {
    ...props.metadata,
    ...(prior.channels?.length ? { channels: prior.channels } : {}),
  }
  props.database
    .prepare(
      'UPDATE publishing_accounts SET external_id = ?, reference = ?, metadata = ? WHERE id = ?',
    )
    .run(props.externalId, props.reference, JSON.stringify(merged), String(match.id))
  return { id: String(match.id) }
}
