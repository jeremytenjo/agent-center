import type { ActivityProject } from '../../../../../../core/activity/projectActivity/projectActivity'
import type { PublishingAdapter } from '../../publishingAdapters/publishingAdapters'
import { getDatabase } from '../../../../../../core/database/databaseConnection/databaseConnection'
import { publishingAccounts } from '../../publishingAccounts/publishingAccounts'
import type { Job } from '../publishingJob/publishingJob'

export const lateWindow = 15 * 60_000

export const maxAttempts = 3

export type PublishingQueueContext = {
  project: ActivityProject
  adapters: Map<string, PublishingAdapter>
  database: ReturnType<typeof getDatabase>['database']
  accounts: ReturnType<typeof publishingAccounts>
  now: () => number
  scope: readonly [string, string]
  find: (props: { id: string }) => { row: Job }
  claim: () => { row: Job | undefined }
  record: (props: { row: Job }) => Promise<void>
}
