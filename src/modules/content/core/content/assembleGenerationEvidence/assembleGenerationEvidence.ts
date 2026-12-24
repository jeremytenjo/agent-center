import { activityKey } from '../../../../../core/activity/projectActivity/projectActivity'
import { redactActivityText } from '../../../../../core/activity/conversationContext/conversationContext'
import { discoverContentOpportunities } from '../discoverContentOpportunities/discoverContentOpportunities'
import { contentError } from '../contentRepository/utils/contentFiles'
import {
  createEvidenceContext,
  type EvidenceProps,
} from './utils/evidenceContext/evidenceContext'
import {
  selectMilestones,
  selectOpportunities,
  selectRangeRevisions,
  selectRelatedContent,
} from './utils/selectEvidenceSources/selectEvidenceSources'
import {
  addKnowledgeFacts,
  collectKnowledge,
} from './utils/collectKnowledgeFacts/collectKnowledgeFacts'
import { addConversationFacts } from './utils/collectConversationFacts/collectConversationFacts'
import { addMilestoneFacts } from './utils/collectMilestoneFacts/collectMilestoneFacts'
import { addGitFacts } from './utils/collectGitFacts/collectGitFacts'

/**
 * The evidence package a content generation draws on: facts from selected
 * opportunities, knowledge, conversations, milestones and Git revisions, with
 * their limitations, references and a fingerprint of the whole package.
 */
export async function assembleGenerationEvidence(props: EvidenceProps) {
  discoverContentOpportunities({ project: props.project })
  const context = createEvidenceContext(props)
  const { opportunities } = selectOpportunities(context)
  const { related } = await selectRelatedContent(context)
  const { rangeIds } = await selectRangeRevisions(context)
  const { milestoneRows } = selectMilestones(context)
  ;[...context.featureIds].forEach((id) => {
    if (context.contextQuery.get(context.projectId, 'feature:' + id))
      context.contextIds.add('feature:' + id)
  })
  if (props.sources.recap && opportunities.length === 0)
    contentError({
      message:
        'There are no qualifying opportunities for a project recap. Select development context or Git revisions.',
    })
  collectKnowledge({ context, hasOpportunities: opportunities.length > 0 })
  addKnowledgeFacts(context)
  addConversationFacts(context)
  const { release } = addMilestoneFacts({ context, milestoneRows })
  await addGitFacts({ context, rangeIds })
  const {
    sources,
    projectId,
    contextQuery,
    featureIds,
    contexts,
    facts,
    factSources,
    limitations,
    records,
    conversations,
    implementationRevisions,
  } = context
  if (sources.release?.releaseEvidence)
    facts.push({
      id: 'release',
      kind: 'release',
      provenance: 'user-supplied',
      text: sources.release.releaseEvidence,
    })
  if (sources.release?.deploymentEvidence)
    facts.push({
      id: 'deployment',
      kind: 'deployment',
      provenance: 'user-supplied',
      text: sources.release.deploymentEvidence,
    })
  if (related)
    facts.push({
      id: 'existing-content',
      kind: 'editorial',
      provenance: 'existing editorial draft',
      text: redactActivityText({
        text: related.metadata.title + '\n' + related.body,
      }).text.slice(0, 6500),
    })
  const owningFeatures = [...featureIds]
  const isProjectScope =
    Boolean(related && !related.featureId) ||
    opportunities.some((item) => !item.featureId) ||
    contexts.some((id) => !contextQuery.get(projectId, id)?.feature_id) ||
    Boolean(sources.range || sources.recap)
  const featureId =
    !isProjectScope && owningFeatures.length === 1 ? owningFeatures[0] : undefined
  const sourceReferences = {
    contexts: [...new Set(contexts)].slice(0, 32),
    records: [...records.keys()],
    conversations: [...conversations.values()],
    revisions: [
      ...new Set([
        ...implementationRevisions,
        ...release.verifiedRevisions,
        ...release.mergedRevisions,
      ]),
    ],
    opportunities: opportunities.map((item) => item.id),
    features: owningFeatures,
  }
  const fingerprint = activityKey({
    parts: [
      JSON.stringify(facts),
      JSON.stringify(sourceReferences),
      JSON.stringify(release),
      JSON.stringify([...limitations]),
      related?.token ?? '',
    ],
  })
  return {
    factSources,
    evidence: {
      facts,
      limitations: [...limitations].slice(0, 12),
      sourceReferences,
      fingerprint,
      featureId,
      release,
      related,
      topic: sources.topic,
    },
  }
}
