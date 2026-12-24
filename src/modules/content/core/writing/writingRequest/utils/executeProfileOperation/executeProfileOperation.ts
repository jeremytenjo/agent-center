import { exportProfile, importProfile } from '../../../writingPortable/writingPortable'
import {
  createProfile,
  currentProfileVersion,
  deleteProfile,
  listProfiles,
  readProfileVersion,
  requireProfile,
  setProfileArchive,
  setProfileDefault,
  updateProfile,
} from '../../../writingProfiles/writingProfiles'
import type { WritingStore } from '../../../writingProfiles/writingProfiles'
import type { WritingOperation } from '../writingOperationSchema/writingOperationSchema'
import { deriveProfile } from '../deriveProfile/deriveProfile'
import { checkProfileVersion } from '../checkProfileVersion/checkProfileVersion'

/** Profile operations: create, read, version, edit, derive, archive, delete, export and import. */
export function executeProfileOperation(props: {
  store: WritingStore
  request: Extract<
    WritingOperation,
    {
      operation:
        | 'profile.create'
        | 'profile.list'
        | 'profile.get'
        | 'profile.versions'
        | 'profile.update'
        | 'profile.default'
        | 'profile.archive'
        | 'profile.restore'
        | 'profile.delete'
        | 'profile.derive'
        | 'profile.export'
        | 'profile.import'
    }
  >
}) {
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
      checkProfileVersion({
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
    case 'profile.derive':
      return deriveProfile({
        store: props.store,
        id: props.request.id,
        version: props.request.version,
        expectedVersion: props.request.expectedVersion,
      })
    case 'profile.export':
      return exportProfile({
        store: props.store,
        ...requireProfile({ store: props.store, id: props.request.id }),
        version: props.request.version,
        exampleIds: [...new Set(props.request.exampleIds)],
      })
    case 'profile.import':
      return importProfile({ store: props.store, input: props.request.input })
  }
}
