import { randomUUID } from 'node:crypto'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import {
  writingInstructions,
  type WritingPreferenceInput,
  type WritingProfileInput,
  type WritingScope,
} from '../../../../../schemas/writing.schema'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { readBrandGuidelines } from '../writingBrand/writingBrand'

export type WritingStore = { database: DatabaseSync; project: ActivityProject }
type Row = Record<string, SQLOutputValue>
export type Profile = WritingProfileInput & {
  id: string
  projectId: string | null
  scope: WritingScope
  activeVersion: number
  isDefault: boolean
  archived: boolean
  createdAt: string
  updatedAt: string
}
export type EffectivePreference = WritingPreferenceInput & { id: string }
export type ProfileVersion = {
  profileId: string
  version: number
  config: WritingProfileInput
  preferences: EffectivePreference[]
  brandDigest?: string
  createdAt: string
}

function decodeProfile(props: { row: Row }): { profile: Profile } {
  const config = JSON.parse(String(props.row.config)) as WritingProfileInput
  const projectId = props.row.project_id === null ? null : String(props.row.project_id)
  return {
    profile: {
      ...config,
      id: String(props.row.id),
      projectId,
      scope: projectId === null ? 'personal' : 'project-brand',
      activeVersion: Number(props.row.active_version),
      isDefault: Boolean(props.row.is_default),
      archived: Boolean(props.row.archived),
      createdAt: String(props.row.created_at),
      updatedAt: String(props.row.updated_at),
    },
  }
}

export function requireProfile(props: {
  store: WritingStore
  id: string
  editable?: boolean
}) {
  const row = props.store.database
    .prepare(
      'SELECT * FROM writing_profiles WHERE id = ? AND (project_id IS NULL OR project_id = ?)',
    )
    .get(props.id, props.store.project.projectId)
  if (!row)
    contentError({
      message: 'Writing profile is unavailable in this project.',
      code: ERROR_CODES.selectionNotFound,
    })
  const { profile } = decodeProfile({ row })
  if (props.editable && profile.archived)
    contentError({
      message: 'Restore the archived writing profile before editing it.',
      code: ERROR_CODES.invalidTransition,
    })
  return { profile }
}

export function listProfiles(props: {
  store: WritingStore
  archived: boolean
  limit: number
  offset: number
}) {
  const rows = props.store.database
    .prepare(`
    SELECT * FROM writing_profiles
    WHERE (project_id IS NULL OR project_id = ?) AND (? OR archived = 0)
    ORDER BY is_default DESC, name COLLATE NOCASE, id LIMIT ? OFFSET ?
  `)
    .all(props.store.project.projectId, Number(props.archived), props.limit, props.offset)
  return { profiles: rows.map((row) => decodeProfile({ row }).profile) }
}

export function readProfileVersion(props: {
  store: WritingStore
  profile: Profile
  version: number
}) {
  const row = props.store.database
    .prepare(`
    SELECT * FROM writing_profile_versions WHERE profile_id = ? AND version = ?
  `)
    .get(props.profile.id, props.version)
  if (!row)
    contentError({
      message: 'Writing profile version was not found.',
      code: ERROR_CODES.selectionNotFound,
    })
  const version: ProfileVersion = {
    profileId: props.profile.id,
    version: props.version,
    config: JSON.parse(String(row.config)) as WritingProfileInput,
    preferences: JSON.parse(String(row.preferences)) as EffectivePreference[],
    createdAt: String(row.created_at),
    brandDigest: row.brand_digest === null ? undefined : String(row.brand_digest),
  }
  return { version }
}

export function profileConfig(props: { profile: Profile }): {
  config: WritingProfileInput
} {
  return {
    config: {
      name: props.profile.name,
      description: props.profile.description,
      instructions: props.profile.instructions,
      useBrandGuidelines: props.profile.useBrandGuidelines,
    },
  }
}

export function recordProfileVersion(props: {
  store: WritingStore
  profile: Profile
  force?: boolean
}) {
  const { config } = profileConfig({ profile: props.profile })
  let brandDigest: string | null = null
  if (config.useBrandGuidelines) {
    const { guidelines } = readBrandGuidelines({
      root: props.store.project.repositoryRoot,
    })
    if (!guidelines)
      contentError({ message: 'The profile requires content/brand-guidelines.md.' })
    config.instructions = guidelines.instructions
    brandDigest = guidelines.digest
  }
  const preferences = props.store.database
    .prepare(`
    SELECT p.id, p.config FROM writing_preference_assignments a
    JOIN writing_preferences p ON p.id = a.preference_id
    WHERE a.profile_id = ? AND p.archived = 0 AND json_extract(p.config, '$.enabled') = 1
    ORDER BY p.id
  `)
    .all(props.profile.id)
    .map((row): EffectivePreference => ({
      id: String(row.id),
      ...(JSON.parse(String(row.config)) as WritingPreferenceInput),
    }))
  const previous =
    props.profile.activeVersion &&
    props.store.database
      .prepare(`
    SELECT config, preferences, brand_digest FROM writing_profile_versions WHERE profile_id = ? AND version = ?
  `)
      .get(props.profile.id, props.profile.activeVersion)
  const configJson = JSON.stringify(config)
  const preferencesJson = JSON.stringify(preferences)
  if (
    !props.force &&
    previous &&
    previous.config === configJson &&
    previous.preferences === preferencesJson &&
    previous.brand_digest === brandDigest
  )
    return { version: props.profile.activeVersion }
  const version = props.profile.activeVersion + 1
  const now = new Date().toISOString()
  props.store.database
    .prepare(`
    INSERT INTO writing_profile_versions(profile_id, version, config, preferences, brand_digest, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `)
    .run(props.profile.id, version, configJson, preferencesJson, brandDigest, now)
  props.store.database
    .prepare(`
    UPDATE writing_profiles SET active_version = ?, updated_at = ? WHERE id = ?
  `)
    .run(version, now, props.profile.id)
  return { version }
}

export function currentProfileVersion(props: { store: WritingStore; profile: Profile }) {
  return props.profile.useBrandGuidelines && !props.profile.archived
    ? recordProfileVersion(props)
    : { version: props.profile.activeVersion }
}

export function assertUnusedWritingId(props: {
  store: WritingStore
  kind: 'profile' | 'example'
  id: string
}) {
  const table = props.kind === 'profile' ? 'writing_profiles' : 'writing_examples'
  if (
    props.store.database
      .prepare(`
    SELECT id FROM ${table} WHERE id = ?
    UNION ALL SELECT id FROM writing_deleted_ids WHERE kind = ? AND id = ?
  `)
      .get(props.id, props.kind, props.id)
  )
    contentError({
      message:
        'The supplied writing identity is already used or has been permanently deleted.',
      code: ERROR_CODES.conflict,
    })
}

function storedConfig(props: { config: WritingProfileInput; scope: WritingScope }) {
  if (
    props.config.useBrandGuidelines &&
    (props.scope !== 'project-brand' ||
      JSON.stringify(props.config.instructions) !==
        JSON.stringify(writingInstructions.parse({})))
  )
    contentError({
      message:
        'Repository guidelines require a project brand profile with empty private voice instructions.',
    })
  return { config: JSON.stringify(props.config) }
}

export function createProfile(props: {
  store: WritingStore
  config: WritingProfileInput
  scope: WritingScope
  id?: string
}) {
  const id = props.id ?? randomUUID()
  assertUnusedWritingId({ store: props.store, id, kind: 'profile' })
  const { config } = storedConfig({ config: props.config, scope: props.scope })
  const now = new Date().toISOString()
  props.store.database
    .prepare(`
    INSERT INTO writing_profiles(id, project_id, name, config, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
  `)
    .run(
      id,
      props.scope === 'personal' ? null : props.store.project.projectId,
      props.config.name,
      config,
      now,
      now,
    )
  const { profile } = requireProfile({ store: props.store, id })
  recordProfileVersion({ store: props.store, profile })
  return requireProfile({ store: props.store, id })
}

export function updateProfile(props: {
  store: WritingStore
  profile: Profile
  config: WritingProfileInput
  force?: boolean
}) {
  const { config } = storedConfig({ config: props.config, scope: props.profile.scope })
  props.store.database
    .prepare('UPDATE writing_profiles SET name = ?, config = ? WHERE id = ?')
    .run(props.config.name, config, props.profile.id)
  const { profile } = requireProfile({ store: props.store, id: props.profile.id })
  recordProfileVersion({ store: props.store, profile, force: props.force })
  return requireProfile({ store: props.store, id: profile.id })
}

export function setProfileDefault(props: { store: WritingStore; profile: Profile }) {
  if (props.profile.archived || props.profile.scope !== 'personal')
    contentError({ message: 'Select an active personal profile as the default.' })
  const now = new Date().toISOString()
  props.store.database
    .prepare(
      'UPDATE writing_profiles SET is_default = 0, updated_at = ? WHERE is_default = 1 AND id <> ?',
    )
    .run(now, props.profile.id)
  props.store.database
    .prepare(
      'UPDATE writing_profiles SET is_default = 1, updated_at = ? WHERE id = ? AND is_default = 0',
    )
    .run(now, props.profile.id)
  return requireProfile({ store: props.store, id: props.profile.id })
}

export function setProfileArchive(props: {
  store: WritingStore
  profile: Profile
  archived: boolean
}) {
  props.store.database
    .prepare(`
    UPDATE writing_profiles SET archived = ?, is_default = 0, updated_at = ? WHERE id = ? AND archived <> ?
  `)
    .run(
      Number(props.archived),
      new Date().toISOString(),
      props.profile.id,
      Number(props.archived),
    )
  const result = requireProfile({ store: props.store, id: props.profile.id })
  if (props.profile.archived && !props.archived) {
    recordProfileVersion({ store: props.store, profile: result.profile })
    return requireProfile({ store: props.store, id: props.profile.id })
  }
  return result
}

export function deleteProfile(props: { store: WritingStore; profile: Profile }) {
  props.store.database
    .prepare(`
    INSERT INTO writing_deleted_ids(kind, id) SELECT 'example', id FROM writing_examples WHERE profile_id = ?
  `)
    .run(props.profile.id)
  props.store.database
    .prepare("INSERT INTO writing_deleted_ids(kind, id) VALUES ('profile', ?)")
    .run(props.profile.id)
  props.store.database
    .prepare('DELETE FROM writing_profiles WHERE id = ?')
    .run(props.profile.id)
  return { deleted: props.profile.id }
}

export function recordExampleDeletion(props: { store: WritingStore; profile: Profile }) {
  const version = props.profile.activeVersion + 1
  const now = new Date().toISOString()
  props.store.database
    .prepare(`
    INSERT INTO writing_profile_versions
    SELECT profile_id, ?, config, preferences, brand_digest, ?
    FROM writing_profile_versions WHERE profile_id = ? AND version = ?
  `)
    .run(version, now, props.profile.id, props.profile.activeVersion)
  props.store.database
    .prepare(
      'UPDATE writing_profiles SET active_version = ?, updated_at = ? WHERE id = ?',
    )
    .run(version, now, props.profile.id)
  return { version }
}
