import type { WritingContextInput } from '../../../../../../../schemas/writing.schema'
import {
  examplesAtVersion,
  exampleMetadataColumns,
  decodeExample,
} from '../../../writingExamples/writingExamples'
import type { WritingStore } from '../../../writingProfiles/writingProfiles'

/**
 * The profile's best-matching examples by format, platform, quality and
 * audience, cut to the reference byte budget on a character boundary.
 */
export function selectWritingExamples(props: {
  store: WritingStore
  input: WritingContextInput
  profileId: string
  destination?: string
  audience: string[]
  version: number
}) {
  const { audience } = props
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
            props.profileId,
            props.input.format,
            props.profileId,
            props.destination ?? null,
            props.profileId,
            JSON.stringify(props.input.qualities.map((quality) => quality.toLowerCase())),
            props.profileId,
            JSON.stringify(audience.map((group) => group.toLowerCase())),
            props.profileId,
            props.version,
            props.version,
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
  return { examples, referenceBytes: props.input.maxReferenceBytes - remaining }
}
