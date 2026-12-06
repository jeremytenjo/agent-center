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
import { readContentGeneration } from '../../content/generateContentDraft/generateContentDraft'
import { inspectReleaseAssertions } from '../../content/validateGeneratedClaims/validateGeneratedClaims'
import { checkWritingCredentials } from '../../writing/checkWritingCredentials/checkWritingCredentials'
import type {
  PublishingAdapter,
  PublishingMedia,
  PublishingPayload,
} from '../publishingAdapters/publishingAdapters'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'

export function publicationHash(props: { value: unknown }) {
  return {
    fingerprint: createHash('sha256').update(JSON.stringify(props.value)).digest('hex'),
  }
}

export function publishingEditorialRevision(props: {
  entry: Awaited<ReturnType<typeof loadContent>>['entry']
}) {
  const {
    publications: _history,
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
  if (
    entry.category === 'changelog' &&
    !entry.metadata.release?.releaseEvidence &&
    !entry.metadata.release?.deploymentEvidence
  )
    errors.push(
      'Add explicit release or deployment evidence before publishing this changelog.',
    )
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
  const capabilities = account?.capabilities ?? props.adapter.capabilities
  if (api && text.length > 1 && !capabilities.includes('threads'))
    errors.push('The chosen account does not support thread publishing.')
  if (text.length > 25) errors.push('Use at most 25 segments per publication.')
  let timeZone: string | undefined
  if (props.selection.scheduledAt) {
    if (!api) errors.push('Choose a connected API account to schedule publication.')
    if (!props.executing && Date.parse(props.selection.scheduledAt) <= Date.now())
      errors.push('Select a future publication time.')
    try {
      timeZone = new Intl.DateTimeFormat('en', {
        timeZone: props.selection.timeZone,
      }).resolvedOptions().timeZone
    } catch {
      errors.push('Enter a recognized IANA time zone.')
    }
  }
  const options = Object.fromEntries(
    Object.entries(props.selection.options).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  )
  Object.entries(options).forEach(([key, value]) => {
    const definition = props.adapter.options?.find((option) => option.id === key)
    if (
      !definition ||
      typeof value !== (definition.type === 'text' ? 'string' : 'boolean')
    )
      errors.push('Unsupported publication option: ' + key)
  })
  if (new Set(props.selection.media).size !== props.selection.media.length)
    errors.push('Select each attachment only once.')
  const selectedSize = entry.media
    .filter((item) => props.selection.media.includes(item.name))
    .reduce((size, item) => size + item.size, 0)
  if (selectedSize > mediaLimit) errors.push('Selected media must total at most 100 MiB.')
  const media: PublishingMedia[] =
    selectedSize > mediaLimit
      ? []
      : props.selection.media.flatMap((name) => {
          const asset = entry.media.find((item) => item.name === name)
          if (!asset || asset.lfsPointer) {
            errors.push('Materialize the colocated media file before publishing: ' + name)
            return []
          }
          const video = /\.(mp4|webm|mov)$/i.test(name)
          if (api && !capabilities.includes(video ? 'video' : 'images'))
            errors.push(
              'The selected account cannot upload ' + name + '. Use manual publication.',
            )
          const { fingerprint, bytes } = publishingMediaBytes({
            project: props.project,
            entryPath: entry.path,
            name,
          })
          return [
            {
              name,
              size: bytes.length,
              alt: entry.metadata.media.find((item) => item.path === name)?.alt,
              fingerprint,
            },
          ]
        })
  if (api && media.length > 1 && !capabilities.includes('multiple-media'))
    errors.push('The account only supports one attachment.')
  const { evidence } = await contentEvidence({
    project: props.project,
    id: props.selection.contentId,
  })
  evidence.unavailable.forEach((item) => {
    const message = `Evidence unavailable (${item.kind}, ${item.reason}).`
    if (item.reason.includes('deleted') || item.reason === 'missing-or-invalidated')
      errors.push(message)
    else warnings.push(message)
  })
  const assertions = inspectReleaseAssertions({
    text: [entry.metadata.title, ...text].join('\n'),
  })
  const release = entry.metadata.release
  if (assertions.release && !release?.releaseEvidence)
    warnings.push(
      'The text refers to release or public availability. Review its release evidence before publishing.',
    )
  if (assertions.deployment && !release?.deploymentEvidence)
    warnings.push(
      'The text refers to deployment. Review its deployment evidence before publishing.',
    )
  if (evidence.truncated)
    warnings.push(
      'The evidence inspector shows a bounded selection. Review remaining references separately.',
    )
  if (entry.metadata.generation) {
    try {
      const run = readContentGeneration({
        project: props.project,
        id: entry.metadata.generation.id,
      })
      const unresolved = run.draft.validation.claims.filter(
        (item) => item.status !== 'supported',
      )
      if (unresolved.length)
        warnings.push(
          `Generation flagged ${unresolved.length} claims for editorial review. Review their evidence in Content Studio.`,
        )
      if (
        run.draft.body.trimEnd() !== entry.body.trimEnd() ||
        run.draft.title !== entry.metadata.title
      )
        warnings.push(
          'The saved content differs from the generated draft. Review the current text and its claims.',
        )
    } catch {
      warnings.push(
        'The original generation and claim assessment are unavailable in this checkout.',
      )
    }
  }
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
            ...(entry.metadata.release
              ? {
                  release: {
                    identifier: entry.metadata.release.identifier,
                    releaseEvidence: entry.metadata.release.releaseEvidence,
                    mergedRevisions: entry.metadata.release.mergedRevisions,
                  },
                }
              : {}),
          },
        }
      : {}),
    scheduledAt: props.selection.scheduledAt
      ? new Date(props.selection.scheduledAt).toISOString()
      : undefined,
    timeZone,
  }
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
      release: entry.metadata.release,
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
