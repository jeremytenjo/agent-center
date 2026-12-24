import type { ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import type { PublicationSelection } from '../../../../../../../schemas/publishing.schema'
import type { loadContent } from '../../../../content/contentIndex/contentIndex'
import type {
  PublishingAdapter,
  PublishingMedia,
  PublishingPayload,
} from '../../../publishingAdapters/publishingAdapters'
import type { publishingAccounts } from '../../../publishingAccounts/publishingAccounts'
import { publishingEditorialRevision } from '../../publishingPreview'

type Entry = Awaited<ReturnType<typeof loadContent>>['entry']
type Account = ReturnType<ReturnType<typeof publishingAccounts>['find']>['account']

export function previewPayload(props: {
  project: ActivityProject
  entry: Entry
  selection: PublicationSelection
  adapter: PublishingAdapter
  account?: Account
  text: string[]
  source: string[]
  media: PublishingMedia[]
  options: PublishingPayload['options']
  timeZone?: string
}): { payload: PublishingPayload } {
  const { entry, account, text, source, media, options, timeZone } = props
  const { revision } = publishingEditorialRevision({ entry })
  const payload: PublishingPayload = {
    projectId: props.project.projectId,
    contentId: entry.id,
    featureId: entry.featureId,
    revision,
    destination: props.adapter.id,
    adapterVersion: props.adapter.version,
    accountId: account?.id,
    externalAccount: account?.externalId,
    title: entry.metadata.title,
    description: entry.metadata.description,
    text,
    // Only reformatting destinations record their source, so payloads (and
    // fingerprints) of Markdown destinations stay as they were approved.
    ...(props.adapter.formatText ? { segments: source } : {}),
    media,
    options,
    ...(props.adapter.includeEntryMetadata
      ? {
          entry: {
            category: entry.category,
            type: entry.metadata.type,
            tags: entry.metadata.tags,
            relatedPosts: entry.metadata.relatedPosts,
          },
        }
      : {}),
    scheduledAt: props.selection.scheduledAt
      ? new Date(props.selection.scheduledAt).toISOString()
      : undefined,
    timeZone,
  }
  return { payload }
}
