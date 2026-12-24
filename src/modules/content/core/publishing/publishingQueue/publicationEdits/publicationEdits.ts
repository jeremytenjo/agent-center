import type { ActivityProject } from '../../../../../../core/activity/projectActivity/projectActivity'
import type { getDatabase } from '../../../../../../core/database/databaseConnection/databaseConnection'
import type { publishingAccounts } from '../../publishingAccounts/publishingAccounts'
import type { PublishingAdapter } from '../../publishingAdapters/publishingAdapters'
import type { publishingPreview } from '../../publishingPreview/publishingPreview'
import type { Job } from '../publishingJob/publishingJob'
import { removePublication } from './utils/removePublication/removePublication'
import { updatePublication } from './utils/updatePublication/updatePublication'

export type PublicationEditsContext = {
  project: ActivityProject
  adapters: Map<string, PublishingAdapter>
  database: ReturnType<typeof getDatabase>['database']
  accounts: ReturnType<typeof publishingAccounts>
  now: () => number
  find: (props: { id: string }) => { row: Job }
  record: (props: { row: Job }) => Promise<void>
}

export function createPublicationEdits(edits: PublicationEditsContext) {
  return {
    remove: (props: { id: string }) => removePublication({ edits, id: props.id }),
    update: (props: {
      id: string
      preview: Awaited<ReturnType<typeof publishingPreview>>['preview']
    }) => updatePublication({ edits, ...props }),
  }
}
