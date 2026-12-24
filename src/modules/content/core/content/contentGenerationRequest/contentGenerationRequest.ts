import { assembleGenerationEvidence } from '../assembleGenerationEvidence/assembleGenerationEvidence'
import { reviewGeneratedContent } from '../reviewGeneratedContent/reviewGeneratedContent'
import { z } from 'zod'
import { resolveContentProjects } from '../resolveContentProjects/resolveContentProjects'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { listTrackedConversations } from '../discoverContentOpportunities/conversationOpportunities/conversationOpportunities'
import { generateContentDraft } from '../generateContentDraft/generateContentDraft'
import {
  readContentGeneration,
  recoverGeneratedEdits,
  saveContentGeneration,
} from '../generateContentDraft/saveContentGeneration/saveContentGeneration'
import { previewContentGeneration } from '../generateContentDraft/prepareContentGeneration/prepareContentGeneration'
import { contentDraftRecovery } from '../contentDraftRecovery/contentDraftRecovery'
import {
  discardGeneration,
  listOpportunities,
  pendingGenerations,
  recoveryEntries,
  relatedEntries,
  setOpportunityStatus,
} from './utils/generationQueries/generationQueries'
import { generationRequestSchema } from './utils/generationRequestSchema/generationRequestSchema'
import { contentError } from '../contentRepository/utils/contentFiles'
import { listAgentModelSettings } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import { buildConversationBrief } from '../conversationBrief/conversationBrief'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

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
  const parsed = generationRequestSchema.safeParse(rest)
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
  switch (request.operation) {
    case 'opportunities':
      return listOpportunities({ project, projects, all: all && !projectId, request })
    case 'conversations':
      return listTrackedConversations({ project, offset: request.offset })
    case 'conversation.brief':
      return buildConversationBrief({
        project,
        conversationId: request.conversationId,
        featureId: request.featureId,
      })
    case 'opportunity.status':
      return setOpportunityStatus({ project, request })
    case 'opportunity.evidence': {
      const { evidence, factSources } = await assembleGenerationEvidence({
        project,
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
    case 'opportunity.related':
      return relatedEntries({ project, request })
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
    case 'generation.pending':
      return pendingGenerations({ project })
    case 'generation.discard':
      return discardGeneration({ project, request })
    case 'models':
      return listAgentModelSettings({ root: project.repositoryRoot })
    case 'recovery.list':
      return recoveryEntries({ project })
    case 'recovery.load':
    case 'recovery.save':
    case 'recovery.discard':
      return contentDraftRecovery({ project, request })
  }
}
