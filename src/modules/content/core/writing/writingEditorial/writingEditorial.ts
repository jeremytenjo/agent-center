import { randomUUID } from 'node:crypto'
import type { SQLOutputValue } from 'node:sqlite'
import type {
  WritingFeedbackInput,
  WritingPreferenceInput,
  WritingScope,
} from '../../../../../schemas/writing.schema'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import {
  readProfileVersion,
  recordProfileVersion,
  requireProfile,
  type Profile,
  type WritingStore,
} from '../writingProfiles/writingProfiles'
import { readStrategy } from '../writingStrategies/writingStrategies'

function decodePreference(props: { row: Record<string, SQLOutputValue> }) {
  return {
    preference: {
      id: String(props.row.id),
      projectId: props.row.project_id === null ? null : String(props.row.project_id),
      config: JSON.parse(String(props.row.config)) as WritingPreferenceInput,
      archived: Boolean(props.row.archived),
      createdAt: String(props.row.created_at),
      updatedAt: String(props.row.updated_at),
      approval: 'approved' as const,
    },
  }
}

export function readPreference(props: { store: WritingStore; id: string }) {
  const row = props.store.database
    .prepare(`
    SELECT * FROM writing_preferences WHERE id = ? AND (project_id IS NULL OR project_id = ?)
  `)
    .get(props.id, props.store.project.projectId)
  if (!row)
    contentError({
      message: 'Editorial preference is unavailable in this project.',
      code: ERROR_CODES.selectionNotFound,
    })
  const { preference } = decodePreference({ row })
  const profileIds = props.store.database
    .prepare(`
    SELECT profile_id FROM writing_preference_assignments WHERE preference_id = ? ORDER BY profile_id
  `)
    .all(props.id)
    .map((item) => String(item.profile_id))
  return { preference: { ...preference, profileIds } }
}

export function listPreferences(props: {
  store: WritingStore
  archived: boolean
  limit: number
  offset: number
  profileId?: string
}) {
  if (props.profileId) requireProfile({ store: props.store, id: props.profileId })
  const rows = props.store.database
    .prepare(`
    SELECT p.* FROM writing_preferences p
    WHERE (p.project_id IS NULL OR p.project_id = ?) AND (? OR p.archived = 0)
      AND (? IS NULL OR EXISTS (SELECT 1 FROM writing_preference_assignments a
        WHERE a.preference_id = p.id AND a.profile_id = ?))
    ORDER BY p.created_at DESC, p.id LIMIT ? OFFSET ?
  `)
    .all(
      props.store.project.projectId,
      Number(props.archived),
      props.profileId ?? null,
      props.profileId ?? null,
      props.limit,
      props.offset,
    )
  return { preferences: rows.map((row) => decodePreference({ row }).preference) }
}

export function savePreference(props: {
  store: WritingStore
  scope: WritingScope
  input: WritingPreferenceInput
}) {
  const id = randomUUID()
  const now = new Date().toISOString()
  props.store.database
    .prepare(`
    INSERT INTO writing_preferences (id, project_id, config, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
  `)
    .run(
      id,
      props.scope === 'personal' ? null : props.store.project.projectId,
      JSON.stringify(props.input),
      now,
      now,
    )
  return readPreference({ store: props.store, id })
}

export function updatePreference(props: {
  store: WritingStore
  id: string
  input?: WritingPreferenceInput
  archived?: boolean
}) {
  const { preference } = readPreference({ store: props.store, id: props.id })
  const config = JSON.stringify(props.input ?? preference.config)
  const archived = props.archived ?? preference.archived
  if (config === JSON.stringify(preference.config) && archived === preference.archived)
    return { preference }
  props.store.database
    .prepare(`
    UPDATE writing_preferences SET config = ?, archived = ?, updated_at = ? WHERE id = ?
  `)
    .run(config, Number(archived), new Date().toISOString(), props.id)
  preference.profileIds.forEach((id) => {
    const { profile } = requireProfile({ store: props.store, id })
    if (!profile.archived) recordProfileVersion({ store: props.store, profile })
  })
  return readPreference({ store: props.store, id: props.id })
}

export function assignPreference(props: {
  store: WritingStore
  profile: Profile
  id: string
  assigned: boolean
  deferVersion?: boolean
}) {
  const { preference } = readPreference({ store: props.store, id: props.id })
  if (preference.projectId !== props.profile.projectId)
    contentError({
      message: 'Use a preference with the same ownership scope as the profile.',
    })
  if (props.assigned && !preference.profileIds.includes(props.profile.id)) {
    const count = Number(
      props.store.database
        .prepare(`
      SELECT count(*) AS count FROM writing_preference_assignments WHERE profile_id = ?
    `)
        .get(props.profile.id)?.count,
    )
    if (count >= 64)
      contentError({ message: 'A profile can have up to 64 assigned preferences.' })
    props.store.database
      .prepare('INSERT INTO writing_preference_assignments VALUES (?, ?)')
      .run(props.profile.id, props.id)
  } else if (!props.assigned) {
    props.store.database
      .prepare(
        'DELETE FROM writing_preference_assignments WHERE profile_id = ? AND preference_id = ?',
      )
      .run(props.profile.id, props.id)
  }
  if (!props.deferVersion)
    recordProfileVersion({ store: props.store, profile: props.profile })
  return readPreference({ store: props.store, id: props.id })
}

export function recordFeedback(props: {
  store: WritingStore
  input: WritingFeedbackInput
}) {
  const { profile } = requireProfile({ store: props.store, id: props.input.profileId })
  readProfileVersion({ store: props.store, profile, version: props.input.profileVersion })
  readStrategy({
    store: props.store,
    id: props.input.strategyId,
    version: props.input.strategyVersion,
  })
  const {
    contentId,
    profileId,
    profileVersion,
    strategyId,
    strategyVersion,
    suggestions,
    ...record
  } = props.input
  const id = randomUUID()
  const createdAt = new Date().toISOString()
  props.store.database
    .prepare(`
    INSERT INTO writing_feedback VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .run(
      id,
      props.store.project.projectId,
      contentId,
      profileId,
      profileVersion,
      strategyId,
      strategyVersion,
      JSON.stringify(record),
      createdAt,
    )
  const insert = props.store.database.prepare(
    'INSERT INTO writing_suggestions(id, feedback_id, config) VALUES (?, ?, ?)',
  )
  suggestions.forEach((input) => insert.run(randomUUID(), id, JSON.stringify(input)))
  return readFeedback({ store: props.store, id })
}

export function readFeedback(props: { store: WritingStore; id: string }) {
  const row = props.store.database
    .prepare('SELECT * FROM writing_feedback WHERE id = ? AND project_id = ?')
    .get(props.id, props.store.project.projectId)
  if (!row)
    contentError({
      message: 'Editorial feedback is unavailable in this project.',
      code: ERROR_CODES.selectionNotFound,
    })
  const suggestions = props.store.database
    .prepare(`
    SELECT id, config, status, reviewed_at, preference_id FROM writing_suggestions WHERE feedback_id = ? ORDER BY id
  `)
    .all(props.id)
    .map((item) => ({
      id: String(item.id),
      config: JSON.parse(String(item.config)) as WritingPreferenceInput,
      status: String(item.status),
      reviewedAt: item.reviewed_at,
      preferenceId: item.preference_id,
    }))
  return {
    feedback: {
      id: props.id,
      contentId: String(row.content_id),
      profileId: String(row.profile_id),
      profileVersion: Number(row.profile_version),
      strategyId: String(row.strategy_id),
      strategyVersion: Number(row.strategy_version),
      createdAt: String(row.created_at),
      ...(JSON.parse(String(row.record)) as Omit<
        WritingFeedbackInput,
        | 'contentId'
        | 'profileId'
        | 'profileVersion'
        | 'strategyId'
        | 'strategyVersion'
        | 'suggestions'
      >),
      suggestions,
    },
  }
}

export function listFeedback(props: {
  store: WritingStore
  contentId?: string
  limit: number
  offset: number
}) {
  const rows = props.store.database
    .prepare(`
    SELECT id, content_id, profile_id, profile_version, strategy_id, strategy_version, created_at,
      json_extract(record, '$.kind') AS kind
    FROM writing_feedback WHERE project_id = ? AND (? IS NULL OR content_id = ?)
    ORDER BY created_at DESC, id LIMIT ? OFFSET ?
  `)
    .all(
      props.store.project.projectId,
      props.contentId ?? null,
      props.contentId ?? null,
      props.limit,
      props.offset,
    )
  return {
    feedback: rows.map((row) => ({
      id: row.id,
      contentId: row.content_id,
      profileId: row.profile_id,
      profileVersion: row.profile_version,
      strategyId: row.strategy_id,
      strategyVersion: row.strategy_version,
      kind: row.kind,
      createdAt: row.created_at,
    })),
  }
}

export function reviewSuggestion(props: {
  store: WritingStore
  feedbackId: string
  id: string
  decision: 'approved' | 'rejected'
}) {
  const { feedback } = readFeedback({ store: props.store, id: props.feedbackId })
  const suggestion = feedback.suggestions.find((item) => item.id === props.id)
  if (!suggestion)
    contentError({
      message: 'Editorial suggestion was not found.',
      code: ERROR_CODES.selectionNotFound,
    })
  if (suggestion.status !== 'pending')
    contentError({
      message: 'This editorial suggestion has already been reviewed.',
      code: ERROR_CODES.invalidTransition,
    })
  let preferenceId: string | null = null
  if (props.decision === 'approved') {
    const { profile } = requireProfile({
      store: props.store,
      id: feedback.profileId,
      editable: true,
    })
    const { preference } = savePreference({
      store: props.store,
      scope: profile.scope,
      input: suggestion.config,
    })
    assignPreference({ store: props.store, profile, id: preference.id, assigned: true })
    preferenceId = preference.id
  }
  props.store.database
    .prepare(
      'UPDATE writing_suggestions SET status = ?, reviewed_at = ?, preference_id = ? WHERE id = ?',
    )
    .run(props.decision, new Date().toISOString(), preferenceId, props.id)
  return readFeedback({ store: props.store, id: props.feedbackId })
}

export function deleteFeedback(props: { store: WritingStore; id: string }) {
  const result = props.store.database
    .prepare('DELETE FROM writing_feedback WHERE id = ? AND project_id = ?')
    .run(props.id, props.store.project.projectId)
  if (!result.changes)
    contentError({
      message: 'Editorial feedback is unavailable in this project.',
      code: ERROR_CODES.selectionNotFound,
    })
  return { deleted: props.id }
}
