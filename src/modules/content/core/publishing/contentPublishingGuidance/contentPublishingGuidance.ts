import { realpath } from 'node:fs/promises'
import { resolveActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'
import type { PublishingAccount } from '../publishingAdapters/publishingAdapters'

function formatAccountLine(account: PublishingAccount): string {
  if (account.mode === 'local') {
    const site = account.profileUrl ?? account.displayName
    return account.path
      ? `- ${account.destination}: ${site} (local repository: \`${account.path}\`)`
      : `- ${account.destination}: ${site}`
  }
  const handle = account.username
    ? account.username.startsWith('@')
      ? account.username
      : `@${account.username}`
    : account.displayName
  const mode = account.mode === 'browser' ? 'computer use' : 'API'
  const url = account.profileUrl ? `, ${account.profileUrl}` : ''
  const channels = account.channels?.length
    ? `, channels: ${account.channels.map((ch) => (account.destination === 'reddit' ? 'r/' + ch : ch)).join(', ')}`
    : ''
  return `- ${account.destination}: ${handle} (${mode}${url}${channels})`
}

/**
 * Formats the connected publishing destinations configured for one project so
 * every Content Agent conversation knows where this project publishes without
 * having to ask or inspect the database.
 */
export function formatPublishingDestinations(props: { accounts: PublishingAccount[] }): {
  guidance?: string
} {
  const connected = [
    ...new Map(props.accounts.map((item) => [item.id, item])).values(),
  ].filter((item) => item.connected)
  if (!connected.length) return { guidance: undefined }
  return {
    guidance: [
      'Publishing destinations configured for this project (use only these accounts and portfolio folder; never read the `publishing_accounts` table):',
      ...connected.map(formatAccountLine),
    ].join('\n'),
  }
}

/**
 * Loads the connected publishing destinations for a repository root, returning
 * `{ guidance: undefined }` when none are configured or unavailable.
 */
export async function readProjectPublishingGuidanceForRoot(props: {
  root: string
}): Promise<{ guidance?: string }> {
  try {
    const root = await realpath(props.root)
    const { project } = await resolveActivityProject({ root })
    const { accounts } = publishingAccounts({ project }).list()
    return formatPublishingDestinations({ accounts })
  } catch {
    return { guidance: undefined }
  }
}
