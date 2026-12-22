import { manageExternalSchedule } from '../../../../../core/activity/externalActivity/manageExternalSchedule/manageExternalSchedule'
import { readPortfolioSite } from '../portfolioSite/portfolioSite'
import { loadContent } from '../../content/contentIndex/contentIndex'
import { publishingRequestSchema } from '../../../../../schemas/publishing.schema'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { resolveContentProjects } from '../../content/resolveContentProjects/resolveContentProjects'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'
import { defaultPublishingRegistry } from '../defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingPreview } from '../publishingPreview/publishingPreview'
import { publishingQueue } from '../publishingQueue/publishingQueue'
import { runPublishingWorker } from '../runPublishingWorker/runPublishingWorker'
import {
  authorizePublishingBatch,
  discardPublishingPlan,
  prepareApprovedPreviews,
  readPublishingPlan,
} from '../publishingBatch/publishingBatch'
import {
  cancelPortfolioPublish,
  readPortfolioSchedule,
} from '../portfolioSchedule/portfolioSchedule'
import {
  publishingPreferencesRoot,
  readPublishingPreferences,
  setAutoSchedulePlans,
} from '../publishingPreferences/publishingPreferences'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'
import {
  approveConfirmedPost,
  publishingJobContentId,
  syncEditorialStatus,
} from '../syncEditorialStatus/syncEditorialStatus'

let schedulerStatus:
  | {
      checkedAt: number
      status: Promise<{ supported: boolean; installed: boolean; diagnostic?: string }>
    }
  | undefined

function publishingSchedulerStatus() {
  if (!schedulerStatus || Date.now() - schedulerStatus.checkedAt > 30_000) {
    schedulerStatus = {
      checkedAt: Date.now(),
      status: manageExternalSchedule({ action: 'status', confirm: false }).catch(() => ({
        supported: process.platform === 'darwin',
        installed: false,
        diagnostic: 'Could not inspect the local activity scheduler.',
      })),
    }
  }
  return { status: schedulerStatus.status }
}

/** Operations that change a post's publishing jobs or publication records. */
const changesPublishing = new Set([
  'authorize',
  'authorize-all',
  'authorize-batch',
  'cancel-portfolio',
  'reschedule',
  'update',
  'record',
  'cancel',
  'recover',
  'verify',
  'reconcile',
  'remove',
])

export async function publishingRequest(props: {
  root: string
  request: unknown
  trusted?: boolean
  describe?: boolean
}) {
  const result = await handlePublishingRequest(props)
  const request = publishingRequestSchema.parse(props.request)
  if (props.describe || !changesPublishing.has(request.operation)) return result
  // Each post owns its publishing status: keep its editorial status in step.
  const { project } = await resolveContentProjects({
    root: props.root,
    projectId:
      'selection' in request
        ? request.selection.projectId
        : 'selections' in request
          ? request.selections[0]!.selection.projectId
          : request.projectId,
  })
  const contentId =
    'selection' in request
      ? request.selection.contentId
      : 'selections' in request
        ? request.selections[0]!.selection.contentId
        : 'jobId' in request
          ? publishingJobContentId({ project, jobId: request.jobId }).contentId
          : undefined
  const contentIds =
    request.operation === 'authorize-batch'
      ? [...new Set(request.selections.map((item) => item.selection.contentId))]
      : contentId
        ? [contentId]
        : []
  const approves = ['authorize', 'authorize-all', 'authorize-batch'].includes(
    request.operation,
  )
  for (const id of contentIds) {
    if (approves)
      await approveConfirmedPost({ project, contentId: id }).catch(() => undefined)
    await syncEditorialStatus({ project, contentId: id }).catch(() => undefined)
  }
  return result
}

async function handlePublishingRequest(props: {
  root: string
  request: unknown
  trusted?: boolean
  describe?: boolean
}) {
  if (readBoundFeature().featureId)
    contentError({
      code: ERROR_CODES.featureScope,
      message: 'Publishing is unavailable in feature agent sessions.',
    })
  const parsed = publishingRequestSchema.safeParse(props.request)
  if (!parsed.success)
    contentError({
      message:
        'Invalid publishing request. ' +
        parsed.error.issues
          .map((issue) => issue.path.join('.') + ' ' + issue.message)
          .join(' '),
    })
  const request = parsed.data
  // Reading or discarding a proposed plan publishes nothing.
  const publicOperation = [
    'catalog',
    'preview',
    'details',
    'plan',
    'discard-plan',
  ].includes(request.operation)
  if (!publicOperation && !props.trusted)
    contentError({
      code: ERROR_CODES.repositoryBoundary,
      message: 'Complete this publishing action in the Agent Center desktop window.',
    })
  if (request.operation === 'set-auto-schedule')
    return setAutoSchedulePlans({ enabled: request.enabled, describe: props.describe })
  const projectId =
    'selection' in request
      ? request.selection.projectId
      : 'selections' in request
        ? request.selections[0]!.selection.projectId
        : request.projectId
  const all = request.operation === 'catalog' && request.all
  const { project, projects, currentProjectId } = await resolveContentProjects({
    root: props.root,
    projectId,
    all,
  })
  const accounts = publishingAccounts({ project })
  const queue = publishingQueue({ project, adapters: defaultPublishingRegistry })
  const adapterFor = (id: string) => {
    const adapter = defaultPublishingRegistry.get(id)
    if (!adapter) contentError({ message: 'The publishing destination is unavailable.' })
    return adapter
  }
  if (request.operation === 'catalog') {
    const scopes = all && !projectId ? projects : [project]
    const accountList = scopes.flatMap(
      (item) => publishingAccounts({ project: item }).list().accounts,
    )
    return {
      projects: projects.map((item) => ({ projectId: item.projectId, name: item.name })),
      currentProjectId,
      destinations: [...defaultPublishingRegistry.values()].map((adapter) => ({
        id: adapter.id,
        label: adapter.label,
        api: Boolean(adapter.publish),
        capabilities: adapter.capabilities,
        manualUrl: adapter.manualUrl,
        oauth: Boolean(adapter.oauth),
        options: adapter.options,
        accountTarget: adapter.accountTarget,
        accountTargetScope: adapter.accountTargetScope ?? 'project',
      })),
      accounts: [
        ...new Map(accountList.map((account) => [account.id, account])).values(),
      ],
      scheduler: await publishingSchedulerStatus().status,
      preferences: readPublishingPreferences(publishingPreferencesRoot()).preferences,
      // Portfolio publishes run through the post's agent, not the queue.
      portfolioSchedules: (
        await readPortfolioSchedule({ repositoryRoot: project.repositoryRoot }).catch(
          () => ({ items: [] }),
        )
      ).items.filter(
        (item) => !request.contentId || item.contentId === request.contentId,
      ),
      jobs: scopes.flatMap(
        (item) =>
          publishingQueue({ project: item, adapters: defaultPublishingRegistry }).list({
            contentId: request.contentId,
          }).jobs,
      ),
    }
  }
  if (request.operation === 'plan')
    return {
      ...(await readPublishingPlan({ project })),
      autoSchedule: readPublishingPreferences(publishingPreferencesRoot()).preferences
        .autoSchedulePlans,
    }
  if (request.operation === 'discard-plan') return discardPublishingPlan({ project })
  const projectName =
    projects.find((item) => item.projectId === project.projectId)?.name ??
    project.projectId
  if (request.operation === 'cancel-portfolio') {
    const { items } = await readPortfolioSchedule({
      repositoryRoot: project.repositoryRoot,
    })
    const item = items.find(
      (entry) => entry.id === request.id && entry.status === 'scheduled',
    )
    if (!item) contentError({ message: 'That portfolio publish is no longer scheduled.' })
    if (props.describe) {
      const { entry } = await loadContent({ project, id: item.contentId }).catch(() => ({
        entry: undefined,
      }))
      return {
        confirmation: {
          title: 'Cancel the scheduled portfolio publish?',
          detail: [
            entry?.metadata.title ?? item.contentId,
            new Intl.DateTimeFormat(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: item.timeZone,
            }).format(new Date(item.scheduledAt)),
          ].join('\n'),
        },
      }
    }
    const result = await cancelPortfolioPublish({
      repositoryRoot: project.repositoryRoot,
      id: item.id,
    })
    await syncEditorialStatus({ project, contentId: item.contentId }).catch(
      () => undefined,
    )
    return result
  }
  if (request.operation === 'authorize-batch')
    return authorizePublishingBatch({
      project,
      projectName,
      selections: request.selections,
      adapterFor,
      queue,
      describe: props.describe,
    })
  if (request.operation === 'authorize-all') {
    const { prepared } = await prepareApprovedPreviews({
      project,
      selections: request.selections,
      adapterFor,
      label: ({ adapter }) => adapter.label,
    })
    if (props.describe) {
      const first = prepared[0]!.preview.payload
      return {
        confirmation: {
          title:
            (first.scheduledAt
              ? 'Authorize scheduled publication to '
              : 'Publish now to ') +
            prepared.length +
            (prepared.length === 1 ? ' destination?' : ' destinations?'),
          detail: [
            first.title,
            'Project ' + projectName,
            first.scheduledAt
              ? new Intl.DateTimeFormat(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'long',
                  timeZone: first.timeZone,
                }).format(new Date(first.scheduledAt))
              : undefined,
            '',
            ...prepared.map(
              (item) =>
                '• ' +
                item.adapter.label +
                ' · ' +
                (item.preview.account?.displayName ?? 'Unknown account') +
                ' · ' +
                item.preview.payload.text.length +
                ' post(s) · ' +
                item.preview.payload.media.length +
                ' attachment(s) · preview ' +
                item.preview.fingerprint.slice(0, 12),
            ),
          ]
            .filter((line) => line !== undefined)
            .join('\n'),
        },
      }
    }
    const results = prepared.map((item) => queue.submit({ preview: item.preview }))
    void runPublishingWorker({ project }).catch(() => undefined)
    return { queued: results.length, results }
  }
  if ('selection' in request) {
    const adapter = adapterFor(request.selection.destination)
    const { preview } = await publishingPreview({
      project,
      selection: request.selection,
      adapter,
    })
    if (request.operation === 'preview') return { preview }
    if (request.fingerprint !== preview.fingerprint || preview.errors.length)
      contentError({
        message:
          preview.errors.join(' ') ||
          'The approved preview changed. Prepare a fresh preview.',
      })
    const payload = preview.payload
    if (request.operation === 'update') {
      const { job } = queue.details({ id: request.jobId })
      if (props.describe)
        return {
          confirmation: {
            title: 'Edit the live publication?',
            detail: [
              payload.title,
              adapter.label + ' · ' + (preview.account?.displayName ?? 'Unknown account'),
              job.parts[0]?.url ?? job.parts[0]?.id,
              'The destination replaces the published text with the approved preview.',
              'Approved preview ' + preview.fingerprint.slice(0, 12),
              ...preview.warnings.slice(0, 5),
            ]
              .filter(Boolean)
              .join('\n'),
          },
        }
      return queue.update({ id: job.id, preview })
    }
    const isManual = request.operation === 'record'
    const replacing = request.operation === 'reschedule' ? request.jobId : undefined
    if (replacing) queue.details({ id: replacing })
    if (
      isManual
        ? Boolean(payload.accountId || payload.scheduledAt)
        : !payload.accountId || !adapter.publish
    )
      contentError({
        message: 'Select the appropriate manual or connected account before continuing.',
      })
    if (isManual && Date.parse(request.evidence.publishedAt) > Date.now())
      contentError({ message: 'A recorded publication time must be in the past.' })
    if (props.describe)
      return {
        confirmation: {
          title: replacing
            ? 'Authorize a new publication time?'
            : isManual
              ? 'Record manual publication?'
              : payload.scheduledAt
                ? 'Authorize scheduled publication?'
                : 'Authorize publication now?',
          detail: [
            payload.title,
            adapter.label +
              ' · ' +
              (preview.account?.displayName ?? 'Manual publication'),
            'Project ' +
              (projects.find((item) => item.projectId === project.projectId)?.name ??
                project.projectId),
            payload.scheduledAt
              ? new Intl.DateTimeFormat(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'long',
                  timeZone: payload.timeZone,
                }).format(new Date(payload.scheduledAt))
              : undefined,
            isManual ? request.evidence.url : undefined,
            isManual ? request.evidence.externalId : undefined,
            isManual
              ? new Date(request.evidence.publishedAt).toLocaleString()
              : undefined,
            payload.text.length +
              ' segment(s) · ' +
              payload.media.length +
              ' attachment(s)',
            'Approved preview ' + preview.fingerprint.slice(0, 12),
            ...preview.warnings.slice(0, 5),
          ]
            .filter(Boolean)
            .join('\n'),
        },
      }
    const result = queue.submit({
      preview,
      replaces: replacing,
      receipt: isManual
        ? {
            id: request.evidence.externalId,
            url: request.evidence.url,
            at: request.evidence.publishedAt,
            verification: 'user-confirmed',
          }
        : undefined,
    })
    void runPublishingWorker({ project }).catch(() => undefined)
    return result
  }
  if (request.operation === 'connect') {
    const adapter = adapterFor(request.destination)
    if (props.describe)
      return {
        confirmation: {
          title: 'Connect publishing account?',
          detail: [
            adapter.label,
            request.target,
            request.ownership === 'personal'
              ? 'Available across projects'
              : 'Restricted to this project',
            'Keychain item ' + request.credential,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      }
    return accounts.connect({
      adapter,
      project,
      reference: request.credential,
      target: request.target,
      ownership: request.ownership,
    })
  }
  if (request.operation === 'connect-browser') {
    const label =
      defaultPublishingRegistry.get(request.destination)?.label ?? request.destination
    const handle = '@' + request.username.trim().replace(/^@+/, '')
    if (props.describe)
      return {
        confirmation: {
          title: 'Add social account for computer use?',
          detail: [
            label,
            handle,
            request.profileUrl,
            request.ownership === 'personal'
              ? 'Available across projects'
              : 'Restricted to this project',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      }
    return accounts.connectBrowser({
      destination: request.destination,
      username: request.username,
      displayName: request.displayName,
      profileUrl: request.profileUrl,
      ownership: request.ownership,
    })
  }
  if (request.operation === 'connect-portfolio') {
    const { site } = await readPortfolioSite({ path: request.path })
    if (props.describe)
      return {
        confirmation: {
          title: 'Link portfolio website?',
          detail: [
            site.siteUrl,
            site.path,
            'Content Agents will write published posts into this repository.',
          ].join('\n'),
        },
      }
    return accounts.connectPortfolio({ site })
  }
  if ('accountId' in request) {
    const { account } = accounts.find({ id: request.accountId, active: true })
    if (props.describe)
      return {
        confirmation: {
          title:
            request.operation === 'disconnect'
              ? 'Disconnect publishing account?'
              : 'Check publishing account?',
          detail:
            account.displayName +
            ' · ' +
            (defaultPublishingRegistry.get(account.destination)?.label ??
              account.destination),
        },
      }
    if (request.operation === 'disconnect') return accounts.disconnect({ id: account.id })
    return {
      account: (
        await accounts.credentials({
          id: account.id,
          adapter: adapterFor(account.destination),
          project,
        })
      ).account,
    }
  }
  const { job } = queue.details({ id: request.jobId })
  if (request.operation === 'details') {
    const current = await loadContent({ project, id: job.contentId }).catch(
      () => undefined,
    )
    return {
      job,
      current: current
        ? { title: current.entry.metadata.title, body: current.entry.body }
        : undefined,
    }
  }
  if (props.describe)
    return {
      confirmation: {
        title: {
          cancel: 'Cancel publishing job?',
          recover: 'Recover publishing job?',
          verify: 'Check remote publication?',
          reconcile: 'Record the confirmed remote result?',
          remove: 'Delete the live publication?',
        }[request.operation],
        detail: [
          job.title,
          adapterFor(job.destination).label,
          job.diagnostic,
          request.operation === 'reconcile'
            ? (request.evidence.url ?? request.evidence.externalId)
            : undefined,
          request.operation === 'remove'
            ? job.parts.length +
              ' remote part(s) will be deleted at the destination. This cannot be undone.'
            : undefined,
          'Job ' + job.id,
        ]
          .filter(Boolean)
          .join('\n'),
      },
    }
  if (request.operation === 'cancel') return queue.cancel({ id: job.id })
  if (request.operation === 'verify') return queue.verify({ id: job.id })
  if (request.operation === 'remove') return queue.remove({ id: job.id })
  if (
    request.operation === 'reconcile' &&
    Date.parse(request.evidence.publishedAt) > Date.now()
  )
    contentError({ message: 'A recorded publication time must be in the past.' })
  const result =
    request.operation === 'reconcile'
      ? queue.reconcile({
          id: job.id,
          receipt: {
            id: request.evidence.externalId,
            url: request.evidence.url,
            at: request.evidence.publishedAt,
            verification: 'user-confirmed',
          },
        })
      : queue.recover({ id: job.id })
  void runPublishingWorker({ project }).catch(() => undefined)
  return result
}
