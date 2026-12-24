import type {
  GenerationFact,
  GenerationFactSource,
  GenerationInput,
} from '../../../../../../../schemas/contentGeneration.schema'
import { type ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../../../core/database/databaseConnection/databaseConnection'
import { readKnowledge } from '../../../../../../../core/knowledge/readKnowledge/readKnowledge'

type KnowledgeRecord = ReturnType<typeof readKnowledge>['records'][number]

export type EvidenceProps = {
  project: ActivityProject
  sources: GenerationInput['sources']
  includeFactSources?: boolean
}

/** The sources a generation package draws on and the facts it has collected so far. */
export type EvidenceContext = ReturnType<typeof createEvidenceContext>

export function createEvidenceContext(props: EvidenceProps) {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const projectId = props.project.projectId
  const conversationSources: { id: string; featureId?: string; selected: boolean }[] = []
  if (props.sources.conversationId)
    conversationSources.push({
      id: props.sources.conversationId,
      featureId:
        props.sources.featureIds.length === 1 ? props.sources.featureIds[0] : undefined,
      selected: true,
    })
  return {
    project: props.project,
    sources: props.sources,
    includeFactSources: props.includeFactSources,
    database,
    projectId,
    contextQuery: database.prepare(
      'SELECT feature_id FROM knowledge_contexts WHERE project_id = ? AND id = ?',
    ),
    contextIds: new Set(props.sources.contextIds),
    recordIds: new Set(props.sources.recordIds),
    featureIds: new Set(props.sources.featureIds),
    revisions: new Set(props.sources.revisions),
    conversationSources,
    contexts: [] as string[],
    facts: [] as GenerationFact[],
    factSources: [] as GenerationFactSource[],
    limitations: new Set<string>(),
    records: new Map<string, KnowledgeRecord>(),
    conversations: new Map<string, { id: string; featureId?: string }>(),
    implementationRevisions: new Set<string>(),
  }
}
