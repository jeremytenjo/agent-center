import { assembleGenerationEvidence } from '../assembleGenerationEvidence/assembleGenerationEvidence'
import { reviewGeneratedContent } from '../reviewGeneratedContent/reviewGeneratedContent'
import {
  contentGenerationPolicy,
  generationPolicySchema,
} from '../contentGenerationPolicy/contentGenerationPolicy'
import { z } from 'zod'
import {
  contentIdSchema,
  contentFieldsSchema,
} from '../../../../../schemas/content.schema'
import {
  generationDigest,
  generationInput,
  opportunityStatus,
} from '../../../../../schemas/contentGeneration.schema'
import { featureIdSchema } from '../../../../../schemas/ids'
import { resolveContentProjects } from '../resolveContentProjects/resolveContentProjects'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import {
  discoverContentOpportunities,
  listTrackedConversations,
  opportunityFromRow,
} from '../discoverContentOpportunities/discoverContentOpportunities'
import {
  generateContentDraft,
  previewContentGeneration,
  readContentGeneration,
  recoverGeneratedEdits,
  saveContentGeneration,
} from '../generateContentDraft/generateContentDraft'
import {
  contentDraftRecovery,
  recoveryRequest,
} from '../contentDraftRecovery/contentDraftRecovery'
import { contentError } from '../contentRepository/utils/contentFiles'
import { listAgentModelSettings } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import { reconcileContent } from '../contentIndex/contentIndex'
import { buildConversationBrief } from '../conversationBrief/conversationBrief'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

const requestSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('opportunities'),
    all: z.boolean().default(false),
    featureId: featureIdSchema.optional(),
    conversationId: z.string().max(240).optional(),
    since: z.iso.datetime().optional(),
    until: z.iso.datetime().optional(),
    format: contentFieldsSchema.shape.type.optional(),
    status: opportunityStatus.optional(),
    offset: z.number().int().min(0).max(10000).default(0),
  }),
  z.strictObject({
    operation: z.literal('conversations'),
    offset: z.number().int().min(0).max(10000).default(0),
  }),
  z.strictObject({
    operation: z.literal('conversation.brief'),
    conversationId: z.string().trim().min(1).max(240),
    featureId: featureIdSchema.optional(),
  }),
  z.strictObject({
    operation: z.literal('opportunity.status'),
    id: generationDigest,
    status: opportunityStatus.exclude(['converted']),
  }),
  z.strictObject({ operation: z.literal('opportunity.related'), id: generationDigest }),
  z.strictObject({ operation: z.literal('opportunity.evidence'), id: generationDigest }),
  z.strictObject({ operation: z.literal('preview'), input: generationInput }),
  z.strictObject({
    operation: z.literal('generate'),
    input: generationInput,
    authorizedKey: generationDigest,
    authorizeModelUse: z.literal(true),
  }),
  z.strictObject({
    operation: z.literal('save'),
    id: z.uuid(),
    title: z.string().trim().min(1).max(240),
    body: z.string().max(512 * 1024),
    confirmEditorialReview: z.literal(true),
    applyToExisting: z.boolean().default(false),
  }),
  z.strictObject({ operation: z.literal('generation.get'), id: z.uuid() }),
  z.strictObject({ operation: z.literal('generation.pending') }),
  z.strictObject({ operation: z.literal('recovery.list') }),
  z.strictObject({
    operation: z.literal('generation.review'),
    id: z.uuid(),
    modelId: z.string().min(1).max(160),
    task: z.enum(['claims', 'stylistic-feedback']),
    authorizeModelUse: z.literal(true),
    contentId: contentIdSchema.optional(),
    expected: generationDigest.optional(),
  }),
  z.strictObject({
    operation: z.literal('generation.edits'),
    id: z.uuid(),
    title: z.string().max(240),
    body: z.string().max(512 * 1024),
  }),
  z.strictObject({ operation: z.literal('generation.discard'), id: z.uuid() }),
  z.strictObject({ operation: z.literal('models') }),
  z.strictObject({ operation: z.literal('policy.get') }),
  z.strictObject({ operation: z.literal('policy.set'), policy: generationPolicySchema }),
  recoveryRequest,
])
const envelope = z.object({ projectId: z.string().min(1).max(256).optional() })

export async function contentGenerationRequest(props: {
  root: string
  request: unknown
}) {
  if (readBoundFeature().featureId)
    contentError({
      code: ERROR_CODES.featureScope,
      message: 'Content generation requires an installation-level session.',
    })
  const { projectId, ...rest } = z
    .object({
      ...envelope.shape,
    })
    .loose()
    .parse(props.request)
  const parsed = requestSchema.safeParse(rest)
  if (!parsed.success)
    contentError({
      code: ERROR_CODES.invalidArguments,
      message: parsed.error.issues
        .map((issue) => issue.path.join('.') + ' ' + issue.message)
        .join('. '),
    })
  const request = parsed.data
  const all = request.operation === 'opportunities' && request.all
  const { project, projects } = await resolveContentProjects({
    root: props.root,
    projectId,
    all,
  })
  const { database } = getDatabase({ repositoryRoot: project.repositoryRoot })
  switch (request.operation) {
    case 'opportunities': {
      const selected = all && !projectId ? projects : [project]
      selected.forEach((item) => discoverContentOpportunities({ project: item }))
      const rows = database
        .prepare(`
        SELECT opportunity.* FROM content_opportunities opportunity
        WHERE project_id IN (SELECT value FROM json_each(?)) AND fingerprint <> ''
        AND NOT EXISTS (SELECT 1 FROM content_opportunity_queue q WHERE q.project_id = opportunity.project_id
          AND q.context_key = opportunity.context_key)
        AND (? IS NULL OR feature_id = ?) AND (? IS NULL OR status = ?)
        AND (? IS NULL OR updated_at >= ?) AND (? IS NULL OR updated_at < ?)
        AND (? IS NULL OR EXISTS (SELECT 1 FROM json_each(data, '$.formats') WHERE value = ?))
        AND (? IS NULL OR json_extract(data, '$.conversation.id') = ?
          OR EXISTS (SELECT 1 FROM knowledge_conversations c
            WHERE c.project_id = opportunity.project_id AND c.context_id = context_key AND c.conversation_id = ?))
        ORDER BY priority DESC, updated_at DESC, id LIMIT 31 OFFSET ?
      `)
        .all(
          JSON.stringify(selected.map((item) => item.projectId)),
          request.featureId ?? null,
          request.featureId ?? null,
          request.status ?? null,
          request.status ?? null,
          request.since ?? null,
          request.since ?? null,
          request.until ?? null,
          request.until ?? null,
          request.format ?? null,
          request.format ?? null,
          request.conversationId ?? null,
          request.conversationId ?? null,
          request.conversationId ?? null,
          request.offset,
        )
      return {
        opportunities: rows.slice(0, 30).map((row) => opportunityFromRow({ row })),
        nextOffset: rows.length > 30 ? request.offset + 30 : undefined,
      }
    }
    case 'conversations':
      return listTrackedConversations({ project, offset: request.offset })
    case 'conversation.brief':
      return buildConversationBrief({
        project,
        conversationId: request.conversationId,
        featureId: request.featureId,
      })
    case 'opportunity.status': {
      const result = database
        .prepare(
          'UPDATE content_opportunities SET status = ? WHERE project_id = ? AND id = ?',
        )
        .run(request.status, project.projectId, request.id)
      if (!result.changes)
        contentError({ message: 'The opportunity is unavailable in this project.' })
      return { status: request.status }
    }
    case 'opportunity.evidence': {
      const { evidence, factSources } = await assembleGenerationEvidence({
        project,
        changelog: false,
        includeFactSources: true,
        sources: {
          opportunityIds: [request.id],
          featureIds: [],
          contextIds: [],
          recordIds: [],
          revisions: [],
        },
      })
      return { facts: evidence.facts, limitations: evidence.limitations, factSources }
    }
    case 'opportunity.related': {
      await reconcileContent({ project })
      const rows = database
        .prepare(`
        SELECT e.content_id AS id, e.title, e.category, e.status FROM content_entries e
        JOIN content_facets f USING (project_id, checkout, path)
        WHERE e.project_id = ? AND e.checkout = ? AND f.kind = 'opportunity' AND f.value = ?
        ORDER BY e.updated_at DESC LIMIT 24
      `)
        .all(project.projectId, project.repositoryRoot, request.id)
      return { entries: rows }
    }
    case 'preview':
      return previewContentGeneration({ project, input: request.input })
    case 'generate':
      return generateContentDraft({
        project,
        input: request.input,
        authorizedKey: request.authorizedKey,
        authorizeModelUse: request.authorizeModelUse,
      })
    case 'save':
      return saveContentGeneration({
        project,
        id: request.id,
        title: request.title,
        body: request.body,
        applyToExisting: request.applyToExisting,
      })
    case 'generation.review':
      return reviewGeneratedContent({
        project,
        id: request.id,
        modelId: request.modelId,
        task: request.task,
        authorizeModelUse: request.authorizeModelUse,
        contentId: request.contentId,
        expected: request.expected,
      })
    case 'generation.edits':
      return recoverGeneratedEdits({
        project,
        id: request.id,
        title: request.title,
        body: request.body,
      })
    case 'generation.get':
      return readContentGeneration({ project, id: request.id })
    case 'generation.pending': {
      const rows = database
        .prepare(`
        SELECT id, json_extract(result, '$.title') AS title, updated_at AS updatedAt
        FROM content_generation_runs WHERE project_id = ? AND result IS NOT NULL
          AND (state = 'draft' OR (state = 'saving' AND updated_at < ?))
        ORDER BY updated_at DESC LIMIT 24
      `)
        .all(project.projectId, Date.now() - 20 * 60_000)
      return { drafts: rows }
    }
    case 'generation.discard': {
      database
        .prepare(
          "DELETE FROM content_generation_runs WHERE project_id = ? AND id = ? AND state = 'draft'",
        )
        .run(project.projectId, request.id)
      return { discarded: true }
    }
    case 'policy.get':
      return contentGenerationPolicy({ project })
    case 'policy.set':
      return contentGenerationPolicy({ project, policy: request.policy })
    case 'models':
      return listAgentModelSettings({ root: project.repositoryRoot })
    case 'recovery.list': {
      await reconcileContent({ project })
      const rows = database
        .prepare(`
        SELECT entry.content_id AS id, entry.title, entry.category
        FROM content_draft_recovery recovery
        JOIN content_entries entry USING (project_id, checkout, content_id)
        WHERE recovery.project_id = ? AND recovery.checkout = ? AND recovery.updated_at >= ?
        ORDER BY recovery.updated_at DESC LIMIT 24
      `)
        .all(project.projectId, project.repositoryRoot, Date.now() - 14 * 86400_000)
      return { edits: rows }
    }
    case 'recovery.load':
    case 'recovery.save':
    case 'recovery.discard':
      return contentDraftRecovery({ project, request })
  }
}
