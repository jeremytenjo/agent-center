import { z } from 'zod'
import { featureIdSchema } from '../../../schemas/ids'
import { knowledgeContextId } from '../../../schemas/knowledge.schema'
import { flushActivityQueue } from '../../activity/activityQueue/activityQueue'
import { resolveContentProjects } from '../../content/resolveContentProjects/resolveContentProjects'
import { contentError } from '../../content/contentRepository/utils/contentFiles'
import {
  createKnowledgeContext,
  associateKnowledgeFeature,
  linkKnowledgeConversation,
  linkKnowledgeRevision,
} from '../manageKnowledgeContext/manageKnowledgeContext'
import {
  listKnowledgeContexts,
  readKnowledgeContext,
} from '../readKnowledgeContext/readKnowledgeContext'
import { refreshKnowledge } from '../refreshKnowledge/refreshKnowledge'
import { processKnowledge } from '../processKnowledge/processKnowledge'
import { createKnowledgeModel } from '../runKnowledgeModel/runKnowledgeModel'
import {
  readKnowledgeSnapshot,
  writeKnowledgeSnapshot,
} from '../writeKnowledgeSnapshot/writeKnowledgeSnapshot'

const projectId = z.string().min(1).max(256).optional()
const contextId = knowledgeContextId
const featureId = featureIdSchema.optional()
const requestSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('list'),
    projectId,
    all: z.boolean().optional(),
    featureId,
    conversationId: z.string().min(1).max(240).optional(),
  }),
  z.strictObject({
    operation: z.literal('create'),
    projectId,
    featureId,
    title: z.string().trim().min(1).max(240).optional(),
  }),
  z.strictObject({
    operation: z.enum(['show', 'refresh', 'preview']),
    projectId,
    contextId,
  }),
  z.strictObject({
    operation: z.literal('associate'),
    projectId,
    contextId,
    featureId: featureIdSchema.nullable(),
  }),
  z.strictObject({
    operation: z.literal('link-conversation'),
    projectId,
    contextId,
    featureId,
    conversationId: z.string().min(1).max(240),
  }),
  z.strictObject({
    operation: z.literal('link-revision'),
    projectId,
    contextId,
    revision: z.string().regex(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/),
  }),
  z.strictObject({
    operation: z.literal('persist'),
    projectId,
    contextId,
    approvedDigest: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  z.strictObject({ operation: z.literal('snapshot'), projectId, contextId, featureId }),
  z.strictObject({
    operation: z.enum(['extract', 'consolidate']),
    projectId,
    contextId,
    authorizeModelUse: z.literal(true),
  }),
])

export async function knowledgeRequest(props: { root: string; request: unknown }) {
  const parsed = requestSchema.safeParse(props.request)
  if (!parsed.success)
    contentError({
      message: parsed.error.issues
        .map((issue) => issue.path.join('.') + ' ' + issue.message)
        .join('. '),
    })
  const request = parsed.data
  const { project, projects, failures } = await resolveContentProjects({
    root: props.root,
    projectId: request.projectId,
    all: request.operation === 'list' && request.all,
  })
  switch (request.operation) {
    case 'list': {
      const results = (request.all && !request.projectId ? projects : [project]).map(
        (item) => {
          const result = listKnowledgeContexts({
            project: item,
            featureId: request.featureId,
            conversationId: request.conversationId,
          })
          return {
            ...result,
            contexts: result.contexts.map((context) => ({
              ...context,
              projectId: item.projectId,
              projectName: item.name,
            })),
          }
        },
      )
      return {
        contexts: results.flatMap((item) => item.contexts),
        truncated: results.some((item) => item.truncated),
        diagnostics: failures,
      }
    }
    case 'create':
      return createKnowledgeContext({
        project,
        featureId: request.featureId,
        title: request.title,
      })
    case 'show':
      return readKnowledgeContext({ project, contextId: request.contextId })
    case 'refresh':
      return refreshKnowledge({ project, contextId: request.contextId })
    case 'associate':
      return associateKnowledgeFeature({
        project,
        contextId: request.contextId,
        featureId: request.featureId,
      })
    case 'link-conversation':
      return linkKnowledgeConversation({
        project,
        contextId: request.contextId,
        conversationId: request.conversationId,
        featureId: request.featureId,
      })
    case 'link-revision':
      return linkKnowledgeRevision({
        project,
        contextId: request.contextId,
        revision: request.revision,
      })
    case 'snapshot': {
      const result = await readKnowledgeSnapshot({
        project,
        contextId: request.contextId,
        featureId: request.featureId,
      })
      return {
        ...result,
        markdown: result.referencesDeletedSource ? undefined : result.markdown,
      }
    }
    case 'preview':
    case 'persist':
      return writeKnowledgeSnapshot({
        project,
        contextId: request.contextId,
        approvedDigest:
          request.operation === 'persist' ? request.approvedDigest : undefined,
      })
    case 'extract':
    case 'consolidate':
      await flushActivityQueue({ root: project.repositoryRoot }).flushed
      await refreshKnowledge({ project, contextId: request.contextId })
      return processKnowledge({
        project,
        contextId: request.contextId,
        authorizeModelUse: request.authorizeModelUse,
        operation: request.operation === 'extract' ? 'extraction' : 'consolidation',
        model: createKnowledgeModel({ root: project.repositoryRoot }).execute,
      })
  }
}
