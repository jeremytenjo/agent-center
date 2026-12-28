import { realpath } from 'node:fs/promises'
import { resolveActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { loadContent } from '../../content/contentIndex/contentIndex'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { checkWritingCredentials } from '../checkWritingCredentials/checkWritingCredentials'
import { readBrandGuidelines } from '../writingBrand/writingBrand'
import { resolveWritingContext } from '../writingContext/writingContext'
import {
  assignPreference,
  deleteFeedback,
  listFeedback,
  listPreferences,
  readFeedback,
  readPreference,
  recordFeedback,
  reviewSuggestion,
  savePreference,
  updatePreference,
} from '../writingEditorial/writingEditorial'
import { requireProfile, type WritingStore } from '../writingProfiles/writingProfiles'
import {
  listStrategies,
  readStrategy,
  saveStrategy,
  setStrategyArchive,
} from '../writingStrategies/writingStrategies'
import { readWritingStyle, saveWritingStyle } from '../writingStyle/writingStyle'
import { readVideoStyle, saveVideoStyle } from '../../videoStyle/videoStyle'
import {
  writingOperationSchema,
  type WritingOperation,
} from './utils/writingOperationSchema/writingOperationSchema'
import { executeProfileOperation } from './utils/executeProfileOperation/executeProfileOperation'
import { executeExampleOperation } from './utils/executeExampleOperation/executeExampleOperation'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

function executeWritingOperation(props: {
  store: WritingStore
  request: WritingOperation
}) {
  switch (props.request.operation) {
    case 'profile.create':
    case 'profile.list':
    case 'profile.get':
    case 'profile.versions':
    case 'profile.update':
    case 'profile.default':
    case 'profile.archive':
    case 'profile.restore':
    case 'profile.delete':
    case 'profile.derive':
    case 'profile.export':
    case 'profile.import':
      return executeProfileOperation({ store: props.store, request: props.request })
    case 'example.list':
    case 'example.get':
    case 'example.create':
    case 'example.update':
    case 'example.delete':
      return executeExampleOperation({ store: props.store, request: props.request })
    case 'preference.list':
      return listPreferences({
        store: props.store,
        archived: props.request.archived,
        limit: props.request.limit,
        offset: props.request.offset,
        profileId: props.request.profileId,
      })
    case 'preference.get':
      return readPreference({ store: props.store, id: props.request.id })
    case 'preference.create':
      return savePreference({
        store: props.store,
        scope: props.request.scope,
        input: props.request.input,
      })
    case 'preference.update':
      return updatePreference({
        store: props.store,
        id: props.request.id,
        input: props.request.input,
      })
    case 'preference.archive':
    case 'preference.restore':
      return updatePreference({
        store: props.store,
        id: props.request.id,
        archived: props.request.operation === 'preference.archive',
      })
    case 'preference.assign':
      return assignPreference({
        store: props.store,
        ...requireProfile({
          store: props.store,
          id: props.request.profileId,
          editable: true,
        }),
        id: props.request.id,
        assigned: props.request.assigned,
      })
    case 'strategy.list':
      return listStrategies({
        store: props.store,
        archived: props.request.archived,
        limit: props.request.limit,
        offset: props.request.offset,
      })
    case 'strategy.get':
      return readStrategy({
        store: props.store,
        id: props.request.id,
        version: props.request.version,
      })
    case 'strategy.versions': {
      readStrategy({ store: props.store, id: props.request.id })
      const versions = props.store.database
        .prepare(`
        SELECT version, created_at FROM writing_strategy_versions WHERE strategy_id = ?
        ORDER BY version DESC LIMIT ? OFFSET ?
      `)
        .all(props.request.id, props.request.limit, props.request.offset)
        .map((row) => ({ version: row.version, createdAt: row.created_at }))
      return { versions }
    }
    case 'strategy.create':
      return saveStrategy({ store: props.store, input: props.request.input })
    case 'strategy.update':
      return saveStrategy({
        store: props.store,
        id: props.request.id,
        input: props.request.input,
      })
    case 'strategy.archive':
    case 'strategy.restore':
      return setStrategyArchive({
        store: props.store,
        id: props.request.id,
        archived: props.request.operation === 'strategy.archive',
      })
    case 'feedback.list':
      return listFeedback({
        store: props.store,
        contentId: props.request.contentId,
        limit: props.request.limit,
        offset: props.request.offset,
      })
    case 'feedback.get':
      return readFeedback({ store: props.store, id: props.request.id })
    case 'feedback.record':
      return recordFeedback({ store: props.store, input: props.request.input })
    case 'feedback.delete':
      return deleteFeedback({ store: props.store, id: props.request.id })
    case 'suggestion.review':
      return reviewSuggestion({
        store: props.store,
        feedbackId: props.request.feedbackId,
        id: props.request.id,
        decision: props.request.decision,
      })
    case 'context.resolve':
      return resolveWritingContext({ store: props.store, input: props.request.input })
    case 'brand.inspect':
      return readBrandGuidelines({ root: props.store.project.repositoryRoot })
    case 'style.get':
      return readWritingStyle({ store: props.store })
    case 'style.save':
      return saveWritingStyle({
        store: props.store,
        scope: props.request.scope,
        prompt: props.request.prompt,
        override: props.request.override,
      })
    case 'videoStyle.get':
      return readVideoStyle({ store: props.store })
    case 'videoStyle.save':
      return saveVideoStyle({
        store: props.store,
        scope: props.request.scope,
        prompt: props.request.prompt,
        override: props.request.override,
      })
  }
}

const pureReads = new Set([
  'profile.list',
  'example.list',
  'example.get',
  'preference.list',
  'preference.get',
  'strategy.list',
  'strategy.get',
  'strategy.versions',
  'feedback.list',
  'feedback.get',
  'brand.inspect',
  'style.get',
  'videoStyle.get',
])
export const writingRequestLimit = 6 * 1024 * 1024

export async function writingRequest(props: { root: string; request: unknown }) {
  if (readBoundFeature().featureId)
    contentError({
      message: 'Private writing management requires an installation-level session.',
      code: ERROR_CODES.featureScope,
    })
  const parsed = writingOperationSchema.safeParse(props.request)
  if (!parsed.success)
    contentError({
      code: ERROR_CODES.invalidArguments,
      message: parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'Request'}: ${issue.message}`)
        .join(' '),
    })
  const request = parsed.data
  if ('input' in request) checkWritingCredentials({ value: request.input })
  const root = await realpath(props.root)
  const { project } = await resolveActivityProject({ root })
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  const store = { database, project }
  if (request.operation === 'feedback.record')
    await loadContent({ project, id: request.input.contentId })
  const deleting =
    request.operation === 'profile.delete' ||
    request.operation === 'example.delete' ||
    request.operation === 'feedback.delete'
  if (deleting) database.exec('PRAGMA secure_delete = ON')
  const { result } = runTransaction({
    database,
    mode: pureReads.has(request.operation) ? 'deferred' : 'immediate',
    run: () => executeWritingOperation({ store, request }),
  })
  if (!deleting) return result
  let walCheckpointed = false
  try {
    walCheckpointed =
      Number(database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy) === 0
  } catch {
    // The primary deletion already committed. A subsequent checkpoint can clear the WAL.
  }
  return {
    ...result,
    deletion: {
      walCheckpointed,
      retainedCopies: [
        'database backups',
        'repository content and Git history',
        'exported files',
        'external publications',
      ],
    },
  }
}
