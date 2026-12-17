import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import {
  writingContextInput,
  writingExampleInput,
  writingFeedbackInput,
  writingId,
  writingPortable,
  writingPreferenceInput,
  writingProfileInput,
  writingScope,
  writingStrategyInput,
  writingTextLimit,
  writingVersion,
} from '../../../../../schemas/writing.schema'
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
import {
  deleteExample,
  listExamples,
  readExample,
  saveExample,
} from '../writingExamples/writingExamples'
import { exportProfile, importProfile } from '../writingPortable/writingPortable'
import {
  createProfile,
  currentProfileVersion,
  deleteProfile,
  listProfiles,
  profileConfig,
  readProfileVersion,
  requireProfile,
  setProfileArchive,
  setProfileDefault,
  updateProfile,
  type WritingStore,
} from '../writingProfiles/writingProfiles'
import {
  listStrategies,
  readStrategy,
  saveStrategy,
  setStrategyArchive,
} from '../writingStrategies/writingStrategies'
import {
  readWritingStyle,
  saveWritingStyle,
} from '../writingStyle/writingStyle'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

const page = {
  limit: z.number().int().min(1).max(50).default(20),
  offset: z.number().int().min(0).max(1_000_000).default(0),
}
const archived = z.boolean().default(false)
const version = writingVersion.optional()
const expectedVersion = writingVersion.optional()
const confirm = z.literal(true)
const id = writingId
const profileId = writingId

const operationSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('profile.create'),
    scope: writingScope,
    input: writingProfileInput,
  }),
  z.strictObject({ operation: z.literal('profile.list'), archived, ...page }),
  z.strictObject({ operation: z.literal('profile.get'), id, version }),
  z.strictObject({
    operation: z.literal('profile.update'),
    id,
    expectedVersion,
    input: writingProfileInput,
  }),
  z.strictObject({ operation: z.literal('profile.default'), id }),
  z.strictObject({ operation: z.enum(['profile.archive', 'profile.restore']), id }),
  z.strictObject({ operation: z.literal('profile.delete'), id, confirm }),
  z.strictObject({ operation: z.literal('profile.versions'), id, ...page }),
  z.strictObject({
    operation: z.literal('profile.derive'),
    id,
    version: writingVersion,
    expectedVersion,
  }),
  z.strictObject({
    operation: z.literal('profile.export'),
    id,
    version,
    exampleIds: z.array(id).max(24).default([]),
  }),
  z.strictObject({ operation: z.literal('profile.import'), input: writingPortable }),
  z.strictObject({ operation: z.literal('example.list'), profileId, version, ...page }),
  z.strictObject({ operation: z.literal('example.get'), profileId, id, version }),
  z.strictObject({
    operation: z.literal('example.create'),
    profileId,
    input: writingExampleInput,
  }),
  z.strictObject({
    operation: z.literal('example.update'),
    profileId,
    id,
    expectedVersion,
    input: writingExampleInput,
  }),
  z.strictObject({ operation: z.literal('example.delete'), profileId, id, confirm }),
  z.strictObject({
    operation: z.literal('preference.list'),
    archived,
    profileId: profileId.optional(),
    ...page,
  }),
  z.strictObject({ operation: z.literal('preference.get'), id }),
  z.strictObject({
    operation: z.literal('preference.create'),
    scope: writingScope,
    input: writingPreferenceInput,
  }),
  z.strictObject({
    operation: z.literal('preference.update'),
    id,
    input: writingPreferenceInput,
  }),
  z.strictObject({ operation: z.enum(['preference.archive', 'preference.restore']), id }),
  z.strictObject({
    operation: z.literal('preference.assign'),
    profileId,
    id,
    assigned: z.boolean(),
  }),
  z.strictObject({ operation: z.literal('strategy.list'), archived, ...page }),
  z.strictObject({ operation: z.literal('strategy.get'), id, version }),
  z.strictObject({ operation: z.literal('strategy.versions'), id, ...page }),
  z.strictObject({
    operation: z.literal('strategy.create'),
    input: writingStrategyInput,
  }),
  z.strictObject({
    operation: z.literal('strategy.update'),
    id,
    input: writingStrategyInput,
  }),
  z.strictObject({ operation: z.enum(['strategy.archive', 'strategy.restore']), id }),
  z.strictObject({
    operation: z.literal('feedback.list'),
    contentId: id.optional(),
    ...page,
  }),
  z.strictObject({ operation: z.literal('feedback.get'), id }),
  z.strictObject({
    operation: z.literal('feedback.record'),
    input: writingFeedbackInput,
  }),
  z.strictObject({ operation: z.literal('feedback.delete'), id, confirm }),
  z.strictObject({
    operation: z.literal('suggestion.review'),
    feedbackId: id,
    id,
    decision: z.enum(['approved', 'rejected']),
    confirm,
  }),
  z.strictObject({ operation: z.literal('context.resolve'), input: writingContextInput }),
  z.strictObject({ operation: z.literal('brand.inspect') }),
  z.strictObject({ operation: z.literal('style.get') }),
  z.strictObject({
    operation: z.literal('style.save'),
    scope: z.enum(['global', 'project']),
    prompt: z.string().max(writingTextLimit),
    override: z.boolean().optional(),
  }),
])
type Operation = z.output<typeof operationSchema>

function checkVersion(props: { current: number; expected?: number }) {
  if (props.expected !== undefined && props.current !== props.expected)
    contentError({
      message: 'The writing profile changed. Reload it before editing.',
      code: ERROR_CODES.staleVersion,
    })
}

function executeWritingOperation(props: { store: WritingStore; request: Operation }) {
  switch (props.request.operation) {
    case 'profile.create':
      return createProfile({
        store: props.store,
        scope: props.request.scope,
        config: props.request.input,
      })
    case 'profile.list':
      return listProfiles({
        store: props.store,
        archived: props.request.archived,
        limit: props.request.limit,
        offset: props.request.offset,
      })
    case 'profile.get': {
      const { profile } = requireProfile({ store: props.store, id: props.request.id })
      const active =
        props.request.version ??
        currentProfileVersion({ store: props.store, profile }).version
      const { version } = readProfileVersion({
        store: props.store,
        profile,
        version: active,
      })
      return {
        profile:
          active > profile.activeVersion
            ? requireProfile({ store: props.store, id: profile.id }).profile
            : profile,
        version,
      }
    }
    case 'profile.versions': {
      const { profile } = requireProfile({ store: props.store, id: props.request.id })
      currentProfileVersion({ store: props.store, profile })
      const versions = props.store.database
        .prepare(`
        SELECT version, created_at, brand_digest FROM writing_profile_versions
        WHERE profile_id = ? ORDER BY version DESC LIMIT ? OFFSET ?
      `)
        .all(profile.id, props.request.limit, props.request.offset)
        .map((row) => ({
          version: row.version,
          createdAt: row.created_at,
          brandDigest: row.brand_digest,
        }))
      return { versions }
    }
    case 'profile.update': {
      const { profile } = requireProfile({
        store: props.store,
        id: props.request.id,
        editable: true,
      })
      checkVersion({
        current: profile.activeVersion,
        expected: props.request.expectedVersion,
      })
      return updateProfile({ store: props.store, profile, config: props.request.input })
    }
    case 'profile.default':
      return setProfileDefault({
        store: props.store,
        ...requireProfile({ store: props.store, id: props.request.id, editable: true }),
      })
    case 'profile.archive':
    case 'profile.restore':
      return setProfileArchive({
        store: props.store,
        ...requireProfile({ store: props.store, id: props.request.id }),
        archived: props.request.operation === 'profile.archive',
      })
    case 'profile.delete':
      return deleteProfile({
        store: props.store,
        ...requireProfile({ store: props.store, id: props.request.id }),
      })
    case 'profile.derive': {
      const { profile } = requireProfile({
        store: props.store,
        id: props.request.id,
        editable: true,
      })
      checkVersion({
        current: profile.activeVersion,
        expected: props.request.expectedVersion,
      })
      const { version } = readProfileVersion({
        store: props.store,
        profile,
        version: props.request.version,
      })
      const { config } = profileConfig({ profile })
      if (
        config.useBrandGuidelines &&
        version.brandDigest !==
          readBrandGuidelines({ root: props.store.project.repositoryRoot }).guidelines
            ?.digest
      )
        contentError({
          message:
            'The checked-out guidelines must match the selected historical version for this brand profile.',
        })
      if (!config.useBrandGuidelines) config.instructions = version.config.instructions
      const updated = updateProfile({ store: props.store, profile, config, force: true })
      if (config.useBrandGuidelines) {
        const derived = readProfileVersion({
          store: props.store,
          profile: updated.profile,
          version: updated.profile.activeVersion,
        })
        if (derived.version.brandDigest !== version.brandDigest)
          contentError({
            message: 'The brand guidelines changed during derivation. Reload and retry.',
            code: ERROR_CODES.conflict,
          })
      }
      return updated
    }
    case 'profile.export':
      return exportProfile({
        store: props.store,
        ...requireProfile({ store: props.store, id: props.request.id }),
        version: props.request.version,
        exampleIds: [...new Set(props.request.exampleIds)],
      })
    case 'profile.import':
      return importProfile({ store: props.store, input: props.request.input })
    case 'example.list':
    case 'example.get': {
      const { profile } = requireProfile({
        store: props.store,
        id: props.request.profileId,
      })
      const active = props.request.version ?? profile.activeVersion
      readProfileVersion({ store: props.store, profile, version: active })
      if (props.request.operation === 'example.get')
        return readExample({
          store: props.store,
          profileId: profile.id,
          version: active,
          id: props.request.id,
        })
      return listExamples({
        store: props.store,
        profileId: profile.id,
        version: active,
        limit: props.request.limit,
        offset: props.request.offset,
      })
    }
    case 'example.create':
    case 'example.update': {
      const { profile } = requireProfile({
        store: props.store,
        id: props.request.profileId,
        editable: true,
      })
      if (props.request.operation === 'example.update')
        checkVersion({
          current: profile.activeVersion,
          expected: props.request.expectedVersion,
        })
      return saveExample({
        store: props.store,
        profile,
        input: props.request.input,
        id: props.request.operation === 'example.update' ? props.request.id : undefined,
      })
    }
    case 'example.delete':
      return deleteExample({
        store: props.store,
        ...requireProfile({ store: props.store, id: props.request.profileId }),
        id: props.request.id,
      })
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
])
export const writingRequestLimit = 6 * 1024 * 1024

export async function writingRequest(props: { root: string; request: unknown }) {
  if (readBoundFeature().featureId)
    contentError({
      message: 'Private writing management requires an installation-level session.',
      code: ERROR_CODES.featureScope,
    })
  const parsed = operationSchema.safeParse(props.request)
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
