import type { publishingCatalog } from '../../../core/publishing/publishingRequest/utils/publishingCatalog/publishingCatalog'
import type { publishingSelectionRequest } from '../../../core/publishing/publishingRequest/utils/publishingSelection/publishingSelection'
import type { PublishingRequest } from '../../../../../schemas/publishing.schema'
import { apiPost } from '../../../../../utils/api/api/api'
import { desktopBridge } from '../../../../../utils/host/host/host'

export type PublishingCatalog = Awaited<ReturnType<typeof publishingCatalog>>
export type PublicationPreview = Extract<
  Awaited<ReturnType<typeof publishingSelectionRequest>>,
  { preview: unknown }
>['preview']
export type PublishingJob = PublishingCatalog['jobs'][number]
export type Destination = PublishingCatalog['destinations'][number]

export function publishingApi<T>(props: { body: unknown }) {
  return apiPost<T>({ path: '/api/content/publishing', body: props.body })
}

export async function confirmPublishing(props: { request: PublishingRequest }) {
  const confirm = desktopBridge()?.confirmPublishing
  if (!confirm)
    throw new Error('Open this project in Agent Center desktop to confirm the action.')
  const result = (await confirm(props.request)) as {
    cancelled?: boolean
    verified?: boolean
    job?: { status: string }
  }
  return { result }
}
