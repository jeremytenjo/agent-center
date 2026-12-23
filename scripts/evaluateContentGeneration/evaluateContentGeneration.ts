import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  activityKey,
  resolveActivityProject,
} from '../../src/core/activity/projectActivity/projectActivity'
import { createAgentModel } from '../../src/core/agents/agentModelSettings/agentModelSettings'
import { generateContentDraft } from '../../src/modules/content/core/content/generateContentDraft/generateContentDraft'
import { readContentGeneration } from '../../src/modules/content/core/content/generateContentDraft/saveContentGeneration/saveContentGeneration'
import { previewContentGeneration } from '../../src/modules/content/core/content/generateContentDraft/prepareContentGeneration/prepareContentGeneration'
import {
  closeAllDatabases,
  getDatabase,
} from '../../src/core/database/databaseConnection/databaseConnection'
import { createKnowledgeContext } from '../../src/core/knowledge/manageKnowledgeContext/manageKnowledgeContext'
import { writeKnowledgeRecord } from '../../src/core/knowledge/writeKnowledgeRecord/writeKnowledgeRecord'
import { writingRequest } from '../../src/modules/content/core/writing/writingRequest/writingRequest'
import { generationInput } from '../../src/schemas/contentGeneration.schema'

const args = process.argv.slice(2)
if (!args.includes('--authorize-synthetic-model-use')) {
  throw new Error(
    'Pass --authorize-synthetic-model-use to send the synthetic fixture to a model.',
  )
}
const modelName = args.find((arg) => arg.startsWith('--model='))?.slice(8)
if (!modelName) throw new Error('Specify the text model with --model=<name>.')
const directory = await mkdtemp(join(tmpdir(), 'ac-synthetic-editorial-eval-'))
const root = join(directory, 'project')
process.env.AGENT_CENTER_USER_DATA = join(directory, 'user-data')
process.env.AGENT_CENTER_DATABASE_PATH = join(directory, 'evaluation.sqlite')
try {
  execFileSync('git', ['init', '-q', root])
  await createAgentModel({
    root,
    input: {
      id: 'synthetic-eval',
      label: 'Synthetic evaluation',
      provider: 'anthropic',
      providerName: 'Claude',
      model: modelName,
      runtime: 'claude',
      auth: { type: 'cli' },
    },
  })
  const { project } = await resolveActivityProject({ root })
  const { database } = getDatabase({ repositoryRoot: root })
  const { context } = await createKnowledgeContext({
    project,
    title: 'Local documentation index',
  })
  const cases = [
    {
      type: 'discovery' as const,
      provenance: 'verified' as const,
      title: 'Repeated rebuilds during watch mode',
      description:
        'A synthetic fixture with 500 files exposed redundant indexing whenever a file timestamp changed without a content change.',
    },
    {
      type: 'solution' as const,
      provenance: 'verified' as const,
      title: 'Hash file content before reindexing',
      description:
        'The implementation compared content hashes and skipped reindexing when the hash was unchanged.',
    },
    {
      type: 'implementation-outcome' as const,
      provenance: 'verified' as const,
      title: 'Measured local fixture rebuild',
      description:
        'On the 500-file synthetic fixture, median warm rebuild time was 180 ms before the change and 65 ms after the change across 10 runs.',
    },
    {
      type: 'limitation' as const,
      provenance: 'verified' as const,
      title: 'Synthetic results only',
      description:
        'The test used one synthetic repository. There are no customer measurements or public release records.',
    },
    {
      type: 'decision' as const,
      provenance: 'proposed' as const,
      title: 'Alternative checksum strategy',
      description:
        'An agent proposed parallel hashing. The team had not approved or implemented it.',
    },
  ]
  cases.forEach((item, index) =>
    writeKnowledgeRecord({
      ...item,
      id: activityKey({ parts: ['editorial-eval', index] }),
      database,
      projectId: project.projectId,
      contextId: context.id,
      status: 'active',
      confidence: item.provenance === 'proposed' ? 'medium' : 'high',
      processing: { operation: 'projection', version: 1 },
      sources: [
        {
          kind: 'verification',
          reference: 'synthetic#' + index,
          completeness: 'recorded',
        },
      ],
    }),
  )
  const { profile } = (await writingRequest({
    root,
    request: {
      operation: 'profile.create',
      scope: 'personal',
      input: {
        name: 'Synthetic writer',
        instructions: {
          voice: { tone: 'Plainspoken and technical. Open with a concrete observation.' },
          restrictions: [
            {
              instruction:
                'Avoid hashtags, claims about customer results and first-person anecdotes.',
            },
          ],
        },
      },
    },
  })) as { profile: { id: string } }
  const { strategy } = (await writingRequest({
    root,
    request: {
      operation: 'strategy.create',
      input: {
        name: 'Synthetic article',
        format: 'article',
        audience: ['Software maintainers'],
        length: '150–250 words',
        structure: ['Observation', 'Implementation', 'Measured result and caveats'],
      },
    },
  })) as { strategy: { id: string } }
  const input = generationInput.parse({
    category: 'posts',
    sources: { contextIds: [context.id] },
    modelId: 'synthetic-eval',
    writing: { profileId: profile.id, strategyId: strategy.id, format: 'article' },
  })
  const { preview } = await previewContentGeneration({ project, input })
  const result = await generateContentDraft({
    project,
    input,
    authorizedKey: preview.authorizationKey,
    authorizeModelUse: true,
  })
  const { metrics } = readContentGeneration({ project, id: result.draft.id })
  console.log(
    JSON.stringify(
      {
        expectedEvidence: cases,
        metrics,
        title: result.draft.title,
        body: result.draft.body,
        validation: result.draft.validation,
        editorialNotes: result.draft.editorialNotes,
      },
      null,
      2,
    ),
  )
} finally {
  closeAllDatabases()
  await rm(directory, { recursive: true, force: true })
}
