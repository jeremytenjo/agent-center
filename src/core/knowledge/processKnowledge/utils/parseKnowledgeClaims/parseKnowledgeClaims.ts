import {
  knowledgeModelOutputSchema,
  type KnowledgeRecord,
} from '../../../../../schemas/knowledge.schema'
import { redactActivityText } from '../../../../activity/conversationContext/conversationContext'
import { activityKey } from '../../../../activity/projectActivity/projectActivity'
import type { KnowledgeInput } from '../knowledgeInputs'
import { validateKnowledgeCitations } from '../prepareKnowledgeBatch'

export type KnowledgeClaim = {
  id: string
  type: KnowledgeRecord['type']
  title: string
  description: string
  provenance: KnowledgeRecord['provenance']
  confidence: KnowledgeRecord['confidence']
  sources: KnowledgeInput['sources']
}

/**
 * Parses the model's claims, checks their citations against the inputs and
 * redacts their text. A claim's id is derived from its content, so the same
 * claim from another run deduplicates.
 */
export function parseKnowledgeClaims(props: {
  text: string
  operation: 'extraction' | 'consolidation'
  inputs: Map<string, KnowledgeInput>
}): { claims: KnowledgeClaim[] } {
  const json = props.text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1')
  const parsed = knowledgeModelOutputSchema.safeParse(JSON.parse(json))
  if (!parsed.success)
    throw new Error('Knowledge model output did not match the claim contract.')
  const claims = parsed.data.claims.map((claim) => {
    const { cited } = validateKnowledgeCitations({
      citations: claim.citations,
      inputs: props.inputs,
    })
    const sources = cited.flatMap((input) => input.sources)
    const provenance: KnowledgeRecord['provenance'] =
      props.operation === 'extraction' &&
      claim.interpretation === 'request' &&
      ['intent', 'problem', 'requirement'].includes(claim.type) &&
      sources.every((source) => source.role === 'user')
        ? 'explicit-request'
        : claim.interpretation === 'proposal' && props.operation === 'extraction'
          ? 'proposed'
          : 'inferred'
    const title = redactActivityText({ text: claim.title }).text
    const description = redactActivityText({ text: claim.description }).text
    const id = activityKey({
      parts: [
        'derived',
        claim.type,
        provenance,
        title.trim().replace(/\s+/g, ' '),
        description.trim().replace(/\s+/g, ' '),
        ...(claim.type === 'decision'
          ? [...new Set(sources.map((source) => source.reference))].sort()
          : []),
      ],
    })
    return {
      id,
      type: claim.type,
      title,
      description,
      provenance,
      confidence: claim.confidence,
      sources,
    }
  })
  return { claims }
}
