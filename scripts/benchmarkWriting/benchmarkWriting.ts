import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import {
  closeDatabase,
  getDatabase,
} from '../../src/core/database/databaseConnection/databaseConnection'
import { writingRequest } from '../../src/modules/content/core/writing/writingRequest/writingRequest'

async function timeSamples(props: {
  count: number
  run: (index: number) => Promise<unknown>
}) {
  const durations: number[] = []
  // Execute serially to measure normal interactive operations on one connection.
  for (let index = 0; index < props.count; index += 1) {
    const start = performance.now()
    await props.run(index)
    durations.push(performance.now() - start)
  }
  durations.sort((a, b) => a - b)
  return {
    medianMs: durations[Math.floor(durations.length * 0.5)],
    p95Ms: durations[Math.floor(durations.length * 0.95)],
  }
}

const directory = await mkdtemp(join(tmpdir(), 'ac-writing-benchmark-'))
const databasePath = join(directory, 'writing.sqlite')
process.env.AGENT_CENTER_DATABASE_PATH = databasePath
const { database } = getDatabase({ databasePath })
const pageSize = Number(database.prepare('PRAGMA page_size').get()?.page_size)
const usedBytes = () =>
  pageSize *
  (Number(database.prepare('PRAGMA page_count').get()?.page_count) -
    Number(database.prepare('PRAGMA freelist_count').get()?.freelist_count))
const textTotals = () =>
  database
    .prepare(
      'SELECT count(*) AS records, sum(length(CAST(body AS BLOB))) AS bytes FROM writing_example_text',
    )
    .get()
const baseline = usedBytes()
const profiles: { root: string; id: string }[] = []
const exampleFields = (index: number) => ({
  title: 'Development note ' + index,
  text:
    '## Development notes\n\n' +
    'The measurements describe the local run and preserve the limitations of the fixture.\n'.repeat(
      30 + (index % 63),
    ),
  classification: index % 5 ? 'user-authored' : 'external-inspiration',
  format: index % 3 ? 'technical-article' : 'social-post',
  tags: ['engineering', 'topic-' + (index % 12)],
  audience: index % 2 ? ['maintainers'] : ['release readers'],
  likes: [index % 3 ? 'technical explanation' : 'opening'],
})
let selectedExampleId = ''
try {
  for (const index of [0, 1, 2]) {
    const root = join(directory, 'project-' + index)
    await mkdir(root)
    execFileSync('git', ['init', '-q', root])
    for (const profileIndex of [0, 1, 2, 3]) {
      const result = await writingRequest({
        root,
        request: {
          operation: 'profile.create',
          scope: profileIndex % 2 ? 'personal' : 'project-brand',
          input: {
            name: 'Writing profile ' + profileIndex,
            instructions: { voice: { tone: 'Matter-of-fact.' } },
          },
        },
      })
      if (!('profile' in result) || !result.profile || !('id' in result.profile))
        throw new Error('Missing profile')
      const id = result.profile.id
      profiles.push({ root, id })
      for (let sample = 0; sample < 100; sample += 1) {
        const saved = await writingRequest({
          root,
          request: {
            operation: 'example.create',
            profileId: id,
            input: exampleFields(sample),
          },
        })
        if (profiles.length === 1 && sample === 0 && 'exampleId' in saved)
          selectedExampleId = saved.exampleId
      }
    }
  }
  const loadedBytes = usedBytes()
  const loadedText = textTotals()
  const selected = profiles[0]!
  const call = (request: Record<string, unknown>) =>
    writingRequest({ root: selected.root, request })
  await call({ operation: 'profile.get', id: selected.id })
  const context = {
    operation: 'context.resolve',
    input: {
      profileId: selected.id,
      format: 'technical-article',
      strategyId: 'technical-blog',
      audience: ['maintainers'],
      qualities: ['technical explanation'],
      maxExamples: 5,
      maxReferenceBytes: 12000,
    },
  }
  console.log(
    JSON.stringify(
      {
        profiles: profiles.length,
        initialBytes: loadedBytes - baseline,
        exampleBodies: loadedText,
        profileGet: await timeSamples({
          count: 101,
          run: () => call({ operation: 'profile.get', id: selected.id }),
        }),
        exampleSelection: await timeSamples({
          count: 101,
          run: () =>
            call({ operation: 'example.list', profileId: selected.id, limit: 20 }),
        }),
        contextResolution: await timeSamples({ count: 101, run: () => call(context) }),
        profileVersionCreation: await timeSamples({
          count: 101,
          run: (index) =>
            call({
              operation: 'profile.update',
              id: selected.id,
              input: {
                name: 'Writing profile 0',
                instructions: { voice: { tone: 'Tone revision ' + index } },
              },
            }),
        }),
        exampleMetadataRevision: await timeSamples({
          count: 101,
          run: (index) =>
            call({
              operation: 'example.update',
              profileId: selected.id,
              id: selectedExampleId,
              input: { ...exampleFields(0), notes: 'Annotation revision ' + index },
            }),
        }),
        revisionStorageGrowth: usedBytes() - loadedBytes,
        exampleBodiesAfterRevisions: textTotals(),
      },
      null,
      2,
    ),
  )
} finally {
  closeDatabase({ databasePath })
  await rm(directory, { recursive: true, force: true })
}
