import type {
  WritingContextInput,
  WritingRule,
} from '../../../../../schemas/writing.schema'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { brandGuidelinesPath } from '../writingBrand/writingBrand'
import {
  examplesAtVersion,
  exampleMetadataColumns,
  decodeExample,
} from '../writingExamples/writingExamples'
import {
  readProfileVersion,
  currentProfileVersion,
  requireProfile,
  type WritingStore,
} from '../writingProfiles/writingProfiles'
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
  const conflicts: {
    kind: 'format' | 'restriction' | 'opposing-restrictions'
    message: string
    dimension?: string
  }[] = []
  if (strategy.config.format !== props.input.format)
    conflicts.push({
      kind: 'format',
      message: 'The selected strategy targets a different content format.',
    })
  const positions = restrictions.flatMap((rule) => (rule.position ? [rule.position] : []))
  const contradicts = (props: {
    restriction: NonNullable<WritingRule['position']>
    recommendation: Pick<NonNullable<WritingRule['position']>, 'dimension' | 'choice'>
  }) =>
    props.restriction.dimension === props.recommendation.dimension &&
    (props.restriction.stance === 'avoid'
      ? props.restriction.choice === props.recommendation.choice
      : props.restriction.choice !== props.recommendation.choice)
  positions.forEach((position, index) => {
    if (
      strategy.config.recommendations.some((recommendation) =>
        contradicts({ restriction: position, recommendation }),
      )
    )
      conflicts.push({
        kind: 'restriction',
        dimension: position.dimension,
        message: `The strategy conflicts with the mandatory instruction to ${position.stance} "${position.choice}".`,
      })
    if (
      positions
        .slice(0, index)
        .some(
          (previous) =>
            previous.dimension === position.dimension &&
            (previous.stance === position.stance
              ? position.stance === 'require' && previous.choice !== position.choice
              : previous.choice === position.choice),
        )
    )
      conflicts.push({
        kind: 'opposing-restrictions',
        dimension: position.dimension,
        message: 'Mandatory writing instructions contain opposing structured choices.',
      })
  })
  const recommendations = strategy.config.recommendations.filter(
    (recommendation) =>
      !positions.some((position) =>
        contradicts({ restriction: position, recommendation }),
      ),
  )
  const rows =
    props.input.maxExamples && props.input.maxReferenceBytes
      ? props.store.database
          .prepare(`
      WITH matches AS (
        SELECT example_id, from_version, 8 AS weight
          FROM writing_example_revisions WHERE profile_id = ? AND format = ?
        UNION ALL
        SELECT example_id, from_version, 4 AS weight
          FROM writing_example_revisions WHERE profile_id = ? AND platform = ?
        UNION ALL
        SELECT example_id, from_version, CASE kind WHEN 'quality' THEN 2 ELSE 1 END AS weight
          FROM writing_example_facets WHERE profile_id = ? AND kind = 'quality'
            AND label IN (SELECT value FROM json_each(?))
        UNION ALL
        SELECT example_id, from_version, 1 AS weight
          FROM writing_example_facets WHERE profile_id = ? AND kind = 'audience'
            AND label IN (SELECT value FROM json_each(?))
      ),
      scores AS (
        SELECT example_id, from_version, sum(weight) AS score FROM matches GROUP BY example_id, from_version
      )
      SELECT ${exampleMetadataColumns}, r.text_digest
      FROM scores s JOIN writing_example_revisions r USING (example_id, from_version)
      JOIN writing_examples e ON e.id = r.example_id
      WHERE ${examplesAtVersion}
      ORDER BY s.score DESC, r.updated_at DESC, r.example_id LIMIT ?
    `)
          .all(
            profile.id,
            props.input.format,
            profile.id,
            strategy.config.destination ?? null,
            profile.id,
            JSON.stringify(props.input.qualities.map((quality) => quality.toLowerCase())),
            profile.id,
            JSON.stringify(audience.map((group) => group.toLowerCase())),
            profile.id,
            active,
            active,
            props.store.project.projectId,
            props.input.maxExamples,
          )
      : []
  let remaining = props.input.maxReferenceBytes
  const readText = props.store.database.prepare(
    'SELECT body FROM writing_example_text WHERE example_id = ? AND digest = ?',
  )
  const examples = rows.flatMap((row) => {
    if (!remaining) return []
    const { example } = decodeExample({ row })
    const text = String(readText.get(example.id, row.text_digest)?.body ?? '')
    const bytes = Buffer.from(text)
    let size = Math.min(bytes.length, remaining)
    while (size < bytes.length && size > 0 && (bytes[size] & 0xc0) === 0x80) size -= 1
    if (size === 0) return []
    remaining -= size
    return [
      {
        id: example.id,
        revision: example.revision,
        title: example.title,
        format: example.format,
        platform: example.platform,
        classification: example.classification,
        originalAuthor: example.originalAuthor,
        sourceUrl: example.sourceUrl,
        likes: example.likes,
        dislikes: example.dislikes,
        text: bytes.subarray(0, size).toString('utf8'),
        truncated: size < bytes.length,
      },
    ]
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
      referenceBytes: props.input.maxReferenceBytes - remaining,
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
