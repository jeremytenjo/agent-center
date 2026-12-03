import type { KnowledgeModel } from '../../../schemas/knowledge.schema'
import { createTextModel } from '../../agents/runTextModel/runTextModel'

export function createKnowledgeModel(props: { root: string; modelId?: string }): {
  execute: KnowledgeModel
} {
  return createTextModel(props)
}
