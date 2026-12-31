import {
  contentSchedulingView,
  setContentScheduling,
} from '../../scheduling/contentScheduling/contentScheduling'
import { publishingRequestSchema } from '../../../../../schemas/publishing.schema'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { resolveContentProjects } from '../../content/resolveContentProjects/resolveContentProjects'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { publishingAccounts } from '../publishingAccounts/publishingAccounts'
import { defaultPublishingRegistry } from '../defaultPublishingRegistry/defaultPublishingRegistry'
import { publishingQueue } from '../publishingQueue/publishingQueue'
import {
  authorizePublishingBatch,
  discardPublishingPlan,
  readPublishingPlan,
} from '../publishingBatch/publishingBatch'
import {
  readPublishesHere,
  setPublishesHere,
} from '../publishingPublisher/publishingPublisher'
import {
  publishingPreferencesRoot,
  readPublishingPreferences,
  setAutoSchedulePlans,
} from '../publishingPreferences/publishingPreferences'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'
import {
  publishingCatalog,
  cancelPortfolioRequest,
} from './utils/publishingCatalog/publishingCatalog'
import { authorizeAllPublishing } from './utils/publishingAuthorization/publishingAuthorization'
import { publishingSelectionRequest } from './utils/publishingSelection/publishingSelection'
import { publishingAccountRequest } from './utils/publishingAccountRequest/publishingAccountRequest'
import { publishingJobRequest } from './utils/publishingJobRequest/publishingJobRequest'
import {
  approveConfirmedPost,
  publishingJobContentId,
  syncEditorialStatus,
} from '../syncEditorialStatus/syncEditorialStatus'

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

/**
 * Every publishing result. Declared rather than inferred so the catalog and
 * preview shapes stay distinct members a caller can pick with Extract.
 */
type PublishingResult =
  | Awaited<ReturnType<typeof contentSchedulingView>>
  | Awaited<ReturnType<typeof setContentScheduling>>
  | Awaited<ReturnType<typeof setAutoSchedulePlans>>
  | Awaited<ReturnType<typeof publishingCatalog>>
  | Awaited<ReturnType<typeof setPublishesHere>>
  | (Awaited<ReturnType<typeof readPublishingPlan>> & {
      autoSchedule: boolean
      publishesHere: boolean
    })
  | Awaited<ReturnType<typeof discardPublishingPlan>>
  | Awaited<ReturnType<typeof cancelPortfolioRequest>>
  | Awaited<ReturnType<typeof authorizePublishingBatch>>
  | Awaited<ReturnType<typeof authorizeAllPublishing>>
  | Awaited<ReturnType<typeof publishingSelectionRequest>>
  | Awaited<ReturnType<typeof publishingJobRequest>>
  | Awaited<ReturnType<typeof publishingAccountRequest>>

async function handlePublishingRequest(props: {
  root: string
  request: unknown
  trusted?: boolean
  describe?: boolean
}): Promise<PublishingResult> {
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
  // Reading or discarding a proposed plan publishes nothing. Saving the daily
  // routine is allowed from a paired phone too (an approved decision): it only
  // writes settings, and every later publish still goes through its own checks.
  const publicOperation = [
    'scheduling-settings',
    'set-scheduling-settings',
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
  if (
    request.operation === 'scheduling-settings' ||
    request.operation === 'set-scheduling-settings'
  ) {
    const root = request.projectId
      ? (await resolveContentProjects({ root: props.root, projectId: request.projectId }))
          .project.repositoryRoot
      : undefined
    return request.operation === 'scheduling-settings'
      ? contentSchedulingView({ root })
      : setContentScheduling({
          root,
          settings: request.settings,
          describe: props.describe,
        })
  }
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
  const projectName =
    projects.find((item) => item.projectId === project.projectId)?.name ??
    project.projectId
  const scope = {
    request,
    describe: props.describe,
    project,
    projects,
    currentProjectId,
    projectName,
    all,
    projectId,
    accounts,
    queue,
    adapterFor,
  }
  if (request.operation === 'catalog') return publishingCatalog({ ...scope, request })
  if (request.operation === 'plan')
    return {
      ...(await readPublishingPlan({ project })),
      autoSchedule: readPublishingPreferences(publishingPreferencesRoot()).preferences
        .autoSchedulePlans,
      publishesHere: readPublishesHere({ repositoryRoot: project.repositoryRoot })
        .publishes,
    }
  if (request.operation === 'set-publisher')
    return setPublishesHere({
      repositoryRoot: project.repositoryRoot,
      enabled: request.enabled,
      describe: props.describe,
    })
  if (request.operation === 'discard-plan') return discardPublishingPlan({ project })
  if (request.operation === 'cancel-portfolio')
    return cancelPortfolioRequest({ ...scope, request })
  if (request.operation === 'authorize-batch')
    return authorizePublishingBatch({
      project,
      projectName,
      selections: request.selections,
      adapterFor,
      queue,
      describe: props.describe,
    })
  if (request.operation === 'authorize-all')
    return authorizeAllPublishing({ ...scope, request })
  if ('selection' in request) return publishingSelectionRequest({ ...scope, request })
  if ('jobId' in request) return publishingJobRequest({ ...scope, request })
  return publishingAccountRequest({ ...scope, request })
}
