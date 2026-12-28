import { randomUUID } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

import { accountHandle, accountKey, matchesAccountKey } from '../accountKey/accountKey'
import type { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'

/**
 * The accounts a project publishes to, committed in `content/accounts.json` so
 * every Mac knows them. Each is named by destination and handle
 * (`x:@SocialSeedHQ`); credentials and sign-ins stay on each Mac.
 */
const committedAccountsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  accounts: z
    .array(
      z.strictObject({
        destination: z.string().min(1).max(80),
        handle: z.string().min(1).max(200),
      }),
    )
    .max(100),
})

export type CommittedAccount = { destination: string; handle: string }

export { accountHandle }

export const committedAccountsFile = (props: { repositoryRoot: string }): string =>
  join(props.repositoryRoot, 'content', 'accounts.json')

export function readCommittedAccounts(props: {
  repositoryRoot: string
}): CommittedAccount[] {
  try {
    const file = committedAccountsFile(props)
    if (!lstatSync(file).isFile()) return []
    const parsed = committedAccountsSchema.safeParse(
      JSON.parse(readFileSync(file, 'utf8')),
    )
    return parsed.success ? parsed.data.accounts : []
  } catch {
    return []
  }
}

/** Writes the project's accounts; no accounts means no file. Unchanged content is not rewritten. */
export function writeCommittedAccounts(props: {
  repositoryRoot: string
  accounts: CommittedAccount[]
}): void {
  const file = committedAccountsFile(props)
  const unique = new Map(props.accounts.map((account) => [accountKey(account), account]))
  const accounts = [...unique.values()].sort((left, right) =>
    accountKey(left).localeCompare(accountKey(right)),
  )
  if (!accounts.length) {
    rmSync(file, { force: true })
    return
  }
  const body = `${JSON.stringify({ schemaVersion: 1, accounts }, null, 2)}\n`
  try {
    if (readFileSync(file, 'utf8') === body) return
  } catch {
    // Missing: written below.
  }
  mkdirSync(join(props.repositoryRoot, 'content'), { recursive: true })
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
  writeFileSync(temporary, body)
  renameSync(temporary, file)
}

/**
 * Selects, on this Mac, the personal accounts the project's committed file
 * names, unless the project already has a choice for that account here.
 */
export function adoptCommittedAccounts(props: {
  database: ReturnType<typeof getDatabase>['database']
  projectId: string
  repositoryRoot: string
}): void {
  const committed = readCommittedAccounts(props)
  if (!committed.length) return
  const rows = props.database
    .prepare(`
    SELECT a.id, a.destination, a.metadata FROM publishing_accounts a
    WHERE a.project_id IS NULL AND a.connected = 1
      AND NOT EXISTS (SELECT 1 FROM publishing_account_projects c
        WHERE c.account_id = a.id AND c.project_id = ?)
  `)
    .all(props.projectId) as { id: string; destination: string; metadata: string }[]
  for (const row of rows) {
    const metadata = JSON.parse(row.metadata) as {
      username?: string
      displayName?: string
    }
    const account = {
      destination: row.destination,
      username: metadata.username,
      displayName: metadata.displayName ?? '',
    }
    if (committed.some((entry) => matchesAccountKey({ key: accountKey(entry), account })))
      props.database
        .prepare(
          'INSERT INTO publishing_account_projects(account_id, project_id, selected) VALUES (?, ?, 1) ON CONFLICT DO NOTHING',
        )
        .run(row.id, props.projectId)
  }
}
