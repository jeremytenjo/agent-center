import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { stringify } from 'yaml'
import {
  activityKey,
  resolveActivityProject,
  type ActivityProject,
} from '../../src/core/activity/projectActivity/projectActivity'
import {
  loadContent,
  mutateContent,
  queryContentIndex,
  reconcileContent,
} from '../../src/modules/content/core/content/contentIndex/contentIndex'
import {
  closeAllDatabases,
  getDatabase,
} from '../../src/core/database/databaseConnection/databaseConnection'

import { createAgentModel } from '../../src/core/agents/agentModelSettings/agentModelSettings'
import { discoverContentOpportunities } from '../../src/modules/content/core/content/discoverContentOpportunities/discoverContentOpportunities'
import { contentDraftRecovery } from '../../src/modules/content/core/content/contentDraftRecovery/contentDraftRecovery'
import { generateContentDraft } from '../../src/modules/content/core/content/generateContentDraft/generateContentDraft'
import {
  saveContentGeneration,
  readContentGeneration,
} from '../../src/modules/content/core/content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import { previewContentGeneration } from '../../src/modules/content/core/content/generateContentDraft/prepareContentGeneration/prepareContentGeneration'
import { createKnowledgeContext } from '../../src/core/knowledge/manageKnowledgeContext/manageKnowledgeContext'
import { writeKnowledgeRecord } from '../../src/core/knowledge/writeKnowledgeRecord/writeKnowledgeRecord'
import { writingRequest } from '../../src/modules/content/core/writing/writingRequest/writingRequest'
import { generationInput } from '../../src/schemas/contentGeneration.schema'

const directory = mkdtempSync(join(tmpdir(), 'agent-center-content-benchmark-'))
process.env.AGENT_CENTER_DATABASE_PATH = join(directory, 'catalog.sqlite')
process.env.AGENT_CENTER_USER_DATA = join(directory, 'isolated-user-data')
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
  const root = project.repositoryRoot
  const { profile } = (await writingRequest({
    root,
    request: {
      operation: 'profile.create',
      scope: 'personal',
      input: { name: 'Benchmark writer' },
    },
  })) as { profile: { id: string } }
  const { strategy } = (await writingRequest({
    root,
    request: {
      operation: 'strategy.create',
      input: { name: 'Benchmark article', format: 'article' },
    },
  })) as { strategy: { id: string } }
  const examples = Array.from({ length: 400 }, (_, index) => index)
  for (const index of examples) {
    await writingRequest({
      root,
      request: {
        operation: 'example.create',
        profileId: profile.id,
        input: {
          title: 'Example ' + index,
          format: 'article',
          classification: 'user-authored',
          text: 'An editorial style reference. '.repeat(12),
          allowedProjectIds: index % 4 ? [project.projectId] : [projects[1]!.projectId],
        },
      },
    })
  }
  await createAgentModel({
    root,
    input: {
      id: 'benchmark-editor',
      label: 'Fixture model',
      provider: 'anthropic',
      providerName: 'Claude',
      runtime: 'claude',
      auth: { type: 'cli' },
      model: 'fixture',
    },
  })
  const generationBefore = bytes().bytes
  const evidence = await Promise.all(
    projects.map(async (item) =>
      Promise.all(
        Array.from({ length: 60 }, async (_, index) => {
          const { context } = await createKnowledgeContext({
            project: item,
            title: 'Context ' + index,
          })
          const id = activityKey({ parts: ['editorial-benchmark', context.id] })
          writeKnowledgeRecord({
            database,
            projectId: item.projectId,
            contextId: context.id,
            id,
            type: 'discovery',
            title: 'Observed change ' + index,
            description: 'Fixture processing took 25 ms.',
            confidence: 'high',
            provenance: 'verified',
            status: 'active',
            processing: { operation: 'projection', version: 1 },
            sources: [
              {
                kind: 'verification',
                reference: 'fixture#' + index,
                completeness: 'recorded',
              },
            ],
          })
          return { context, id }
        }),
      ),
    ),
  )
  start = performance.now()
  const discovery = projects.map((item) =>
    discoverContentOpportunities({ project: item, limit: 60 }),
  )
  const discoveryMs = elapsed(start)
  start = performance.now()
  const noChanges = projects.map((item) =>
    discoverContentOpportunities({ project: item }),
  )
  const unchangedDiscoveryMs = elapsed(start)
  const example = evidence[0]![0]!
  const input = generationInput.parse({
    category: 'posts',
    sources: { contextIds: [example.context.id] },
    writing: { profileId: profile.id, strategyId: strategy.id, format: 'article' },
    modelId: 'benchmark-editor',
  })
  start = performance.now()
  const { preview } = await previewContentGeneration({ project, input })
  const contextAssemblyMs = elapsed(start)
  let simulatedModelCalls = 0
  const runs = await Promise.allSettled(
    Array.from({ length: 8 }, () =>
      generateContentDraft({
        project,
        input,
        authorizedKey: preview.authorizationKey,
        authorizeModelUse: true,
        model: async () => {
          simulatedModelCalls++
          await new Promise((resolve) => setTimeout(resolve, 25))
          const text = JSON.stringify({
            title: 'Fixture discovery',
            titleCitations: [],
            media: [],
            editorialNotes: [],
            blocks: [
              {
                markdown: 'Fixture processing took 25 ms.',
                kind: 'factual',
                citations: [{ source: 'knowledge:' + example.id, quote: '25 ms' }],
              },
            ],
          })
          return { text, model: 'fixture', provider: 'fixture' }
        },
      }),
    ),
  )
  const successful = runs.find((result) => result.status === 'fulfilled')
  if (!successful) throw new Error('Fixture generation did not complete.')
  const { draft } = successful.value
  start = performance.now()
  const saved = await saveContentGeneration({
    project,
    id: draft.id,
    title: draft.title,
    body: draft.body,
    applyToExisting: false,
  })
  const draftSaveMs = elapsed(start)
  const savedEntry = (await loadContent({ project, id: saved.contentId })).entry
  start = performance.now()
  await contentDraftRecovery({
    project,
    request: {
      operation: 'recovery.save',
      id: saved.contentId,
      draft: {
        token: savedEntry.token!,
        body: 'Private edit for recovery.',
        fields: {},
        listDrafts: {},
      },
    },
  })
  const recoveryWriteMs = elapsed(start)
  start = performance.now()
  await contentDraftRecovery({
    project,
    request: { operation: 'recovery.load', id: saved.contentId },
  })
  const recoveryReadMs = elapsed(start)
  const generation = {
    writingExamples: examples.length,
    examplesIncluded: preview.exampleCount,
    discovered: discovery.reduce((count, item) => count + item.changed, 0),
    discoveryMs,
    unchangedDiscoveryMs,
    unchangedContextsProcessed: noChanges.reduce(
      (count, item) => count + item.checked,
      0,
    ),
    contextAssemblyMs,
    simulatedRequests: runs.length,
    simulatedModelCalls,
    duplicateRequestsDeferred: runs.filter((item) => item.status === 'rejected').length,
    ...readContentGeneration({ project, id: draft.id }).metrics,
    draftSaveMs,
    recoveryWriteMs,
    recoveryReadMs,
    evidenceAndGenerationGrowthBytes: bytes().bytes - generationBefore,
  }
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
        generation,
      },
      null,
      2,
    ),
  )
} finally {
  closeAllDatabases()
  rmSync(directory, { recursive: true, force: true })
}
