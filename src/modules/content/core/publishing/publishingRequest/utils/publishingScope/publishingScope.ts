import type { PublishingRequest } from '../../../../../../../schemas/publishing.schema'
import type { ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import type { publishingAccounts } from '../../../publishingAccounts/publishingAccounts'
import type { publishingQueue } from '../../../publishingQueue/publishingQueue'
import type { defaultPublishingRegistry } from '../../../defaultPublishingRegistry/defaultPublishingRegistry'
import type { resolveContentProjects } from '../../../../content/resolveContentProjects/resolveContentProjects'

type Adapter = NonNullable<ReturnType<typeof defaultPublishingRegistry.get>>
type Resolved = Awaited<ReturnType<typeof resolveContentProjects>>

/** What every publishing operation works with once its project is resolved. */
export type PublishingScope<Request extends PublishingRequest = PublishingRequest> = {
  request: Request
  describe?: boolean
  project: ActivityProject
  projects: Resolved['projects']
  currentProjectId: Resolved['currentProjectId']
  projectName: string
  all: boolean | undefined
  projectId?: string
  accounts: ReturnType<typeof publishingAccounts>
  queue: ReturnType<typeof publishingQueue>
  adapterFor: (id: string) => Adapter
}

export type RequestFor<Operation extends PublishingRequest['operation']> = Extract<
  PublishingRequest,
  { operation: Operation }
>
