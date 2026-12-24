import type { GenerationInput } from '../../../../../../../schemas/contentGeneration.schema'
import { instructionVersion } from '../../contentGenerationRuns/contentGenerationRuns'
import type { prepareContentGeneration } from '../../prepareContentGeneration/prepareContentGeneration'
import type { parseGenerationOutput } from '../parseGenerationOutput/parseGenerationOutput'
import type { validateGeneratedClaims } from '../../../validateGeneratedClaims/validateGeneratedClaims'

type Prepared = Awaited<ReturnType<typeof prepareContentGeneration>>

export function buildGeneratedDraft(props: {
  id: string
  input: GenerationInput
  prepared: Prepared
  output: ReturnType<typeof parseGenerationOutput>['output']
  validation: ReturnType<typeof validateGeneratedClaims>
}) {
  const { id, prepared, validation } = props

  return {
    id,
    category: props.input.category,
    title: props.output.title,
    body: props.output.blocks.map((block) => block.markdown).join('\n\n'),
    validation,
    media: props.output.media,
    editorialNotes: props.output.editorialNotes,
    references: prepared.evidence.sourceReferences,
    featureId: prepared.evidence.featureId,
    release: prepared.evidence.release,
    profile: prepared.context.profile,
    strategy: {
      id: prepared.context.strategy.id,
      version: prepared.context.strategy.version,
      format: prepared.context.strategy.format,
      destination: prepared.context.strategy.destination,
    },
    audience: prepared.context.audience,
    fingerprint: prepared.evidence.fingerprint,
    model: prepared.modelInfo,
    instructionVersion,
    generatedAt: new Date().toISOString(),
    related: prepared.evidence.related
      ? {
          id: prepared.evidence.related.metadata.id,
          token: prepared.evidence.related.token,
          category: prepared.evidence.related.category,
        }
      : undefined,
  }
}
