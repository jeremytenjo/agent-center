import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { resolveActivityProject } from '../../src/core/activity/projectActivity/projectActivity'
import { mutateContent } from '../../src/modules/content/core/content/contentIndex/contentIndex'
import { closeAllDatabases } from '../../src/core/database/databaseConnection/databaseConnection'
import { publishingAccounts } from '../../src/modules/content/core/publishing/publishingAccounts/publishingAccounts'
import {
  publishingRegistry,
  type PublishingAdapter,
} from '../../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'
import { publishingPreview } from '../../src/modules/content/core/publishing/publishingPreview/publishingPreview'
import { publishingQueue } from '../../src/modules/content/core/publishing/publishingQueue/publishingQueue'
import { publicationSelection } from '../../src/schemas/publishing.schema'

const directory = await mkdtemp(join(tmpdir(), 'ac-publishing-benchmark-'))
process.env.AGENT_CENTER_DATABASE_PATH = join(directory, 'profile', 'test.sqlite')
const root = join(directory, 'repo')
const samples = new Map<string, number[]>()
const batches = 20
const readCredential = async () => ({
  credential: { accessToken: 'benchmark-credential' },
})

async function measure<T>(props: { label: string; run: () => T | Promise<T> }) {
  const before = performance.now()
  const result = await props.run()
  const values = samples.get(props.label) ?? []
  values.push(performance.now() - before)
  samples.set(props.label, values)
  return { result }
}

try {
  await mkdir(root)
  execFileSync('git', ['init', '-q', root])
  const { project } = await resolveActivityProject({ root })
  let duringSend: (() => Promise<void>) | undefined
  const adapter: PublishingAdapter = {
    contractVersion: 1,
    version: 1,
    id: 'benchmark',
    label: 'Benchmark',
    capabilities: ['text', 'identity', 'immediate'],
    async connect() {
      return {
        identity: {
          externalId: 'fixture',
          displayName: 'Fixture account',
          permissions: ['write'],
          capabilities: ['text', 'identity', 'immediate'],
        },
      }
    },
    async validate() {
      return { errors: [], warnings: [] }
    },
    async publish(props) {
      await duringSend?.()
      return {
        receipt: {
          id: props.payload.contentId,
          at: new Date().toISOString(),
          verification: 'provider-confirmed',
        },
      }
    },
  }
  const { entries: adapters } = publishingRegistry({ adapters: [adapter] })
  const { account } = await publishingAccounts({ project, readCredential }).connect({
    project,
    adapter,
    reference: 'benchmark',
    ownership: 'project',
  })
  let now = Date.now()
  const queue = publishingQueue({ project, adapters, readCredential, now: () => now })
  await Array.from({ length: batches }, (_, index) => index).reduce(
    async (prior, index) => {
      await prior
      const created = await mutateContent({
        project,
        request: {
          action: 'create',
          category: 'posts',
          fields: {
            status: 'approved',
            title: 'Publishing sample ' + index,
            type: 'article',
          },
          body: 'Fixture article ' + index + '.\n',
        },
      })
      assert.ok('entry' in created && created.entry)
      const due = Date.now() + 10_000 + index
      const selection = publicationSelection.parse({
        contentId: created.entry.id,
        destination: adapter.id,
        accountId: account.id,
        scheduledAt: new Date(due).toISOString(),
      })
      const { result } = await measure({
        label: 'Preview assembly',
        run: () => publishingPreview({ project, adapter, selection }),
      })
      const { result: scheduled } = await measure({
        label: 'Schedule insertion',
        run: () => queue.submit(result),
      })
      now = due - 1
      await measure({ label: 'Idle scheduling scan', run: () => queue.process() })
      now = due
      const content = join(root, created.entry.path)
      const moved = join(directory, 'temporarily-moved-content')
      if (index % 2) duringSend = () => rename(content, moved)
      await measure({
        label: 'Due job processing with mocked provider',
        run: () => queue.process(),
      })
      if (index % 2) {
        duringSend = undefined
        await rename(moved, content)
        await measure({
          label: 'Local metadata recovery',
          run: async () => {
            queue.recover({ id: scheduled.job.id })
            await queue.process()
          },
        })
      }
      assert.equal(queue.details({ id: scheduled.job.id }).job.status, 'published')
    },
    Promise.resolve(),
  )
  console.table(
    [...samples].map(([operation, values]) => {
      const sorted = [...values].sort((a, b) => a - b)
      return {
        operation,
        samples: values.length,
        medianMs: sorted[Math.floor(sorted.length / 2)].toFixed(2),
        p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2),
      }
    }),
  )
} finally {
  closeAllDatabases()
  await rm(directory, { recursive: true, force: true })
}
