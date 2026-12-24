import type {
  WritingContextInput,
  WritingRule,
} from '../../../../../schemas/writing.schema'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { brandGuidelinesPath } from '../writingBrand/writingBrand'
import {
  readProfileVersion,
  currentProfileVersion,
  requireProfile,
  type WritingStore,
} from '../writingProfiles/writingProfiles'
import { writingConflicts } from './utils/writingConflicts/writingConflicts'
import { selectWritingExamples } from './utils/selectWritingExamples/selectWritingExamples'
import { readStrategy } from '../writingStrategies/writingStrategies'

function readWritingContext(props: { store: WritingStore; input: WritingContextInput }) {
  const { profile } = requireProfile({
    store: props.store,
    id: props.input.profileId,
    editable: props.input.profileVersion === undefined,
  })
  const active =
    props.input.profileVersion ??
    currentProfileVersion({ store: props.store, profile }).version
  const { version } = readProfileVersion({ store: props.store, profile, version: active })
  const { strategy } = readStrategy({
    store: props.store,
    id: props.input.strategyId,
    version: props.input.strategyVersion,
    active: true,
  })
  const preferences = version.preferences.filter(
    (item) => item.formats.length === 0 || item.formats.includes(props.input.format),
  )
  const restrictions: WritingRule[] = [
    ...version.config.instructions.restrictions,
    ...preferences.filter((item) => item.intent === 'mandatory').map((item) => item.rule),
  ]
  const audience = [
    ...new Set([
      ...props.input.audience,
      ...strategy.config.audience,
      ...version.config.instructions.audience,
    ]),
  ]
  const { conflicts, recommendations } = writingConflicts({
    restrictions,
    strategy,
    format: props.input.format,
  })
  const { examples, referenceBytes } = selectWritingExamples({
    store: props.store,
    input: props.input,
    profileId: profile.id,
    destination: strategy.config.destination,
    audience,
    version: active,
  })
  return {
    context: {
      projectId: props.store.project.projectId,
      format: props.input.format,
      profile: {
        id: profile.id,
        name: version.config.name,
        scope: profile.scope,
        version: active,
      },
      voice: version.config.instructions.voice,
      preferredExpressions: version.config.instructions.preferredExpressions,
      discouragedExpressions: version.config.instructions.discouragedExpressions,
      preferences,
      restrictions,
      strategy: {
        id: strategy.id,
        version: strategy.version,
        ...strategy.config,
        recommendations,
      },
      audience,
      examples,
      referenceBytes,
      conflicts,
      requiresReview: conflicts.length > 0,
      sources: {
        brand: version.brandDigest
          ? { path: brandGuidelinesPath, digest: version.brandDigest }
          : undefined,
        examples: examples.map((example) => ({
          id: example.id,
          revision: example.revision,
          url: example.sourceUrl,
        })),
      },
      referencePolicy:
        'Use only the selected qualities as writing references. Follow mandatory writing restrictions. Preserve attribution and ground factual claims and personal experiences in verified evidence.',
    },
  }
}

export function resolveWritingContext(props: {
  store: WritingStore
  input: WritingContextInput
}) {
  return runTransaction({
    database: props.store.database,
    mode: props.input.profileVersion === undefined ? 'immediate' : 'deferred',
    run: () => readWritingContext(props),
  }).result
}
