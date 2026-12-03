import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { stringify } from 'yaml'
import {
  resolveActivityProject,
  type ActivityProject,
} from '../../src/core/activity/projectActivity/projectActivity'
import {
  loadContent,
  mutateContent,
  queryContentIndex,
  reconcileContent,
} from '../../src/core/content/contentIndex/contentIndex'
import {
  closeAllDatabases,
  getDatabase,
} from '../../src/core/database/databaseConnection/databaseConnection'

const directory = mkdtempSync(join(tmpdir(), 'agent-center-content-benchmark-'))
process.env.AGENT_CENTER_DATABASE_PATH = join(directory, 'catalog.sqlite')
const projects: ActivityProject[] = []
const timestamp = '2026-12-03T16:00:00Z'
const entriesPerProject = 240
const body =
  '\n## Development notes\n\n' +
  'This fixture follows a representative engineering update with sample implementation details.\n\n'.repeat(
    30,
  )
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const elapsed = (start: number) => Number((performance.now() - start).toFixed(2))

try {
  for (const projectNumber of [1, 2, 3]) {
    const root = join(directory, 'project-' + projectNumber)
    mkdirSync(root)
    execFileSync('git', ['init', '-q', root])
    if (projectNumber !== 1) {
      mkdirSync(join(root, 'plans/example'), { recursive: true })
      writeFileSync(join(root, 'plans/example/feature.ts'), 'export default {}')
      writeFileSync(
        join(root, 'agent-center.config.ts'),
        'export default {features: {path: "plans"}}',
      )
    }
    for (const index of Array.from({ length: entriesPerProject }, (_, value) => value)) {
      const owner = projectNumber !== 1 && index % 2 ? join(root, 'plans/example') : root
      const category = index % 5 ? 'posts' : 'changelog'
      const path = join(owner, 'content', category, `2026-12-03-entry-${index}`)
      const linked = index % 4 === 0
      mkdirSync(path, { recursive: true })
      writeFileSync(
        join(path, 'index.md'),
        '---\n' +
          stringify({
            schemaVersion: 1,
            id: `project-${projectNumber}-entry-${index}`,
            title: 'Development update ' + index,
            type: index % 5 ? 'development-update' : 'milestone',
            status: index % 3 ? 'draft' : 'approved',
            createdAt: timestamp,
            updatedAt: timestamp,
            tags: ['engineering', 'tag-' + (index % 20)],
            media: linked ? [{ path: 'preview.png' }] : [],
          }) +
          '---\n' +
          body +
          (linked ? '\n![Preview](preview.png)\n' : ''),
      )
      if (linked) writeFileSync(join(path, 'preview.png'), png)
    }
    projects.push((await resolveActivityProject({ root })).project)
  }

  const project = projects[0]!
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  const bytes = () => {
    const pages = Number(database.prepare('PRAGMA page_count').get()?.page_count)
    const size = Number(database.prepare('PRAGMA page_size').get()?.page_size)
    return { bytes: pages * size }
  }
  const before = bytes().bytes
  let start = performance.now()
  const initial = await Promise.all(
    projects.map((item) => reconcileContent({ project: item })),
  )
  const initialMs = elapsed(start)
  const indexGrowthBytes = bytes().bytes - before
  start = performance.now()
  const unchanged = await Promise.all(
    projects.map((item) => reconcileContent({ project: item })),
  )
  const unchangedMs = elapsed(start)
  const { entry } = await loadContent({ project, id: 'project-1-entry-1' })
  start = performance.now()
  await mutateContent({
    project,
    request: {
      action: 'update',
      id: entry.id,
      expected: entry.token!,
      body: body + '\nOne manual edit.\n',
    },
  })
  const updateMs = elapsed(start)
  const samples = Array.from({ length: 101 }, () => {
    const started = performance.now()
    queryContentIndex({
      projects,
      filters: { type: 'development-update', status: 'draft', tag: 'tag-3' },
    })
    return elapsed(started)
  }).sort((a, b) => a - b)
  console.log(
    JSON.stringify(
      {
        projects: projects.length,
        entries: initial.reduce((sum, item) => sum + item.processed, 0),
        skipped: unchanged.reduce((sum, item) => sum + item.skipped, 0),
        initialMs,
        unchangedMs,
        updateMs,
        globalQueryMedianMs: samples[50],
        globalQueryP95Ms: samples[95],
        indexGrowthBytes,
      },
      null,
      2,
    ),
  )
} finally {
  closeAllDatabases()
  rmSync(directory, { recursive: true, force: true })
}
