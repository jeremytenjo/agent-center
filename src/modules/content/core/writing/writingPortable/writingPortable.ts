import {
  writingExampleInput,
  writingProfileInput,
  type WritingPortable,
  type WritingPreferenceInput,
} from '../../../../../schemas/writing.schema'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import { assignPreference, savePreference } from '../writingEditorial/writingEditorial'
import {
  assertUnusedWritingId,
  createProfile,
  currentProfileVersion,
  readProfileVersion,
  recordProfileVersion,
  requireProfile,
  type Profile,
  type WritingStore,
} from '../writingProfiles/writingProfiles'
import { readExample, saveExample } from '../writingExamples/writingExamples'

export function exportProfile(props: {
  store: WritingStore
  profile: Profile
  version?: number
  exampleIds: string[]
}) {
  const active =
    props.version ??
    currentProfileVersion({ store: props.store, profile: props.profile }).version
  const { version } = readProfileVersion({
    store: props.store,
    profile: props.profile,
    version: active,
  })
  const examples = props.exampleIds.map((id) => {
    const { example, effectiveProjectIds } = readExample({
      store: props.store,
      profileId: props.profile.id,
      version: active,
      id,
    })
    const { revision: _revision, ...portable } = example
    return { ...portable, allowedProjectIds: effectiveProjectIds }
  })
  const preferences =
    props.version === undefined && !props.profile.archived
      ? props.store.database
          .prepare(`
      SELECT p.config FROM writing_preference_assignments a JOIN writing_preferences p ON p.id = a.preference_id
      WHERE a.profile_id = ? AND p.archived = 0 ORDER BY p.id
    `)
          .all(props.profile.id)
          .map((row) => JSON.parse(String(row.config)) as WritingPreferenceInput)
      : version.preferences.map((preference) => {
          const { id: _id, ...input } = preference
          return input
        })
  const exported: WritingPortable = {
    schemaVersion: 1,
    profile: {
      id: props.profile.id,
      scope: props.profile.scope,
      name: version.config.name,
      description: version.config.description,
      instructions: version.config.instructions,
    },
    preferences,
    examples,
  }
  return { profile: exported, sourceVersion: active }
}

export function importProfile(props: { store: WritingStore; input: WritingPortable }) {
  const ids = new Set<string>()
  props.input.examples.forEach((example) => {
    if (
      ids.has(example.id) ||
      Date.parse(example.updatedAt) < Date.parse(example.createdAt)
    )
      contentError({
        message: 'Imported examples need unique identities and valid timestamp order.',
      })
    assertUnusedWritingId({ store: props.store, kind: 'example', id: example.id })
    ids.add(example.id)
  })
  const { profile } = createProfile({
    store: props.store,
    scope: props.input.profile.scope,
    id: props.input.profile.id,
    config: writingProfileInput.parse({
      name: props.input.profile.name,
      description: props.input.profile.description,
      instructions: props.input.profile.instructions,
    }),
  })
  props.input.preferences.forEach((input) => {
    const { preference } = savePreference({
      store: props.store,
      scope: profile.scope,
      input,
    })
    assignPreference({
      store: props.store,
      profile,
      id: preference.id,
      assigned: true,
      deferVersion: true,
    })
  })
  const { version } = recordProfileVersion({
    store: props.store,
    profile,
    force: props.input.examples.length > 0,
  })
  props.input.examples.forEach((example) => {
    const { id, createdAt, updatedAt, ...fields } = example
    saveExample({
      store: props.store,
      profile,
      input: writingExampleInput.parse(fields),
      imported: { id, createdAt, updatedAt },
      version,
    })
  })
  const result = requireProfile({ store: props.store, id: profile.id })
  return result
}
