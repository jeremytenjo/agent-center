import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { PublicationSelection } from '../../../../../schemas/publishing.schema'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { checkContentDirectory } from '../../content/checkContentDirectory/checkContentDirectory'
import { contentEvidence } from '../../content/contentEvidence/contentEvidence'
import { loadContent } from '../../content/contentIndex/contentIndex'
import {
  contentError,
  readContentFile,
} from '../../content/contentRepository/utils/contentFiles'
import {
  checkMediaBytes,
  mediaLimit,
} from '../../content/contentRepository/utils/contentMarkdown'
import { checkWritingCredentials } from '../../writing/checkWritingCredentials/checkWritingCredentials'
import type {
  PublishingAccount,
  PublishingAdapter,
  PublishingCapability,
} from '../publishingAdapters/publishingAdapters'
import { previewSchedule } from './utils/previewSchedule/previewSchedule'
import { previewMedia } from './utils/previewMedia/previewMedia'
import { previewEvidenceWarnings } from './utils/previewEvidenceWarnings/previewEvidenceWarnings'
import { previewPayload } from './utils/previewPayload/previewPayload'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'
import { POST_VIDEO_REQUIRED, hasPostVideo } from '../postVideo/postVideo'

export function publicationHash(props: { value: unknown }) {
  return {
    fingerprint: createHash('sha256').update(JSON.stringify(props.value)).digest('hex'),
  }
}

export function publishingEditorialRevision(props: {
  entry: Awaited<ReturnType<typeof loadContent>>['entry']
}) {
  // The publication history and the planned sends change as sends go out, so a
  // queued send of the same post stays valid when another one is recorded.
  const {
    publications: _history,
    schedule: _planned,
    updatedAt: _lastEdit,
    ...editorial
  } = props.entry.metadata
  const { fingerprint } = publicationHash({
    value: [props.entry.featureId, props.entry.category, editorial, props.entry.body],
  })
  return { revision: fingerprint }
}

export function publishingMediaBytes(props: {
  project: ActivityProject
  entryPath: string
  name: string
}) {
  const path = join(props.project.repositoryRoot, props.entryPath)
  checkContentDirectory({ root: props.project.repositoryRoot, path })
  const { bytes } = readContentFile({ path: join(path, props.name), limit: mediaLimit })
  checkMediaBytes({ name: props.name, bytes })
  return { bytes, fingerprint: createHash('sha256').update(bytes).digest('hex') }
}

/**
 * An API account's capabilities are a snapshot from when it connected, and
 * every adapter's connect reports its full list, so read the current
 * adapter's. Browser and local accounts declare their own.
 */
function previewCapabilities(props: {
  account?: PublishingAccount
  adapter: PublishingAdapter
}): { capabilities: PublishingCapability[] } {
  const { account, adapter } = props
  return {
    capabilities:
      account && account.mode !== 'browser' && account.mode !== 'local'
        ? adapter.capabilities
        : (account?.capabilities ?? adapter.capabilities),
  }
}

export async function publishingPreview(props: {
  project: ActivityProject
  selection: PublicationSelection
  adapter: PublishingAdapter
  executing?: boolean
}) {
  const { entry } = await loadContent({
    project: props.project,
    id: props.selection.contentId,
  })
  const account = props.selection.accountId
    ? publishingAccounts({ project: props.project }).find({
        id: props.selection.accountId,
        active: true,
      }).account
    : undefined
  if (account && account.destination !== props.adapter.id)
    contentError({ message: 'The selected account belongs to a different destination.' })

  const errors: string[] = []
  const warnings: string[] = []
  if (!['approved', 'scheduled', 'published'].includes(entry.metadata.status))
    errors.push(
      'Save and approve this content in the editor before authorizing publication.',
    )
  if (entry.metadata.publications.length >= 32)
    errors.push('This entry has reached its portable publication history limit.')
  if (!hasPostVideo({ media: entry.metadata.media.map((item) => item.path) }))
    errors.push(POST_VIDEO_REQUIRED)
  entry.diagnostics
    .filter((item) => item.severity === 'error')
    .forEach((item) => errors.push(item.message))
  const source = props.selection.segments ?? [entry.body]
  if (props.selection.segments && source.join('\n\n').trimEnd() !== entry.body.trimEnd())
    errors.push(
      'Save the exact thread sequence in the editor, separated by blank lines, and prepare it again.',
    )
  if (source.some((part) => !part.trim()))
    errors.push('Every publication segment needs text.')
  // Each destination reformats the Markdown into what it accepts.
  const formatted = props.adapter.formatText?.({ text: source }) ?? {
    text: source,
    warnings: [],
  }
  const text = formatted.text
  warnings.push(...formatted.warnings)
  if (text.some((part) => !part.trim()))
    errors.push('A formatted post has no text. Add text beside images or other media.')
  const api = Boolean(account)
  if (account && !props.adapter.publish)
    errors.push('This destination uses manual publication.')
  if (account?.expiresAt && account.expiresAt <= Date.now() && !props.executing)
    warnings.push(
      'The last checked credential has expired. Replace it in Keychain before this job runs.',
    )
  const { capabilities } = previewCapabilities({ account, adapter: props.adapter })
  if (api && text.length > 1 && !capabilities.includes('threads'))
    errors.push('The chosen account does not support thread publishing.')
  if (text.length > 25) errors.push('Use at most 25 segments per publication.')
  const { timeZone, options } = previewSchedule({
    selection: props.selection,
    adapter: props.adapter,
    api,
    executing: props.executing,
    errors,
  })
  const { media } = previewMedia({
    project: props.project,
    entry,
    selection: props.selection,
    api,
    capabilities,
    errors,
  })
  const { evidence } = await contentEvidence({
    project: props.project,
    id: props.selection.contentId,
  })
  previewEvidenceWarnings({
    project: props.project,
    entry,
    text,
    evidence,
    errors,
    warnings,
  })
  const { payload } = previewPayload({
    project: props.project,
    entry,
    selection: props.selection,
    adapter: props.adapter,
    account,
    text,
    source,
    media,
    options,
    timeZone,
  })
  checkWritingCredentials({
    value: [
      payload.title,
      payload.description,
      payload.text,
      payload.media.map((asset) => asset.alt),
    ],
  })
  const validation = await props.adapter.validate({
    payload,
    account,
    project: props.project,
    source: {
      path: entry.path,
      milestones: evidence.milestones.map((item) => ({
        kind: item.kind,
        revision: item.revision,
        source: item.source,
      })),
    },
  })
  const { fingerprint } = publicationHash({ value: payload })
  const { fingerprint: duplicateKey } = publicationHash({
    value: [
      payload.projectId,
      payload.destination,
      payload.externalAccount,
      payload.text,
      payload.media,
      payload.options,
    ],
  })
  if (
    !props.executing &&
    entry.metadata.publications.some(
      (item) => item.status !== 'withdrawn' && item.payloadFingerprint === duplicateKey,
    )
  )
    errors.push('This payload is already recorded in repository publication history.')
  return {
    preview: {
      payload,
      fingerprint,
      duplicateKey,
      account,
      publicBaseUrl: validation.publicBaseUrl,
      entryPath: entry.path,
      entryToken: entry.token,
      errors: [...new Set([...errors, ...validation.errors])],
      warnings: [...new Set([...warnings, ...validation.warnings])],
      publications: entry.metadata.publications,
    },
  }
}
