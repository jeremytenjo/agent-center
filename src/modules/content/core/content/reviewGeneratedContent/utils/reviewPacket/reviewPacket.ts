import { generationSources } from '../../../../../../../schemas/contentGeneration.schema'
import type { ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import { assembleGenerationEvidence } from '../../../assembleGenerationEvidence/assembleGenerationEvidence'
import { loadContent } from '../../../contentIndex/contentIndex'
import { contentError } from '../../../contentRepository/utils/contentFiles'
import type { readContentGeneration } from '../../../generateContentDraft/saveContentGeneration/saveContentGeneration'

/**
 * What the model reviews: a draft's claims against current evidence, or the
 * saved and approved entry against the original draft for stylistic feedback.
 */
export async function reviewPacket(props: {
  project: ActivityProject
  task: 'claims' | 'stylistic-feedback'
  contentId?: string
  expected?: string
  run: ReturnType<typeof readContentGeneration>
  inputs: unknown
}) {
  let content: Awaited<ReturnType<typeof loadContent>>['entry'] | undefined
  let facts: Awaited<ReturnType<typeof assembleGenerationEvidence>>['evidence']['facts'] =
    []
  if (props.task === 'stylistic-feedback') {
    if (!props.contentId || props.contentId !== props.run.contentId)
      contentError({ message: 'Choose the saved entry for this generation.' })
    content = (await loadContent({ project: props.project, id: props.contentId })).entry
    if (content.token !== props.expected || content.metadata.status !== 'approved')
      contentError({
        message:
          'Save and approve the current editorial version before analyzing its style.',
      })
  } else {
    const selectors = generationSources.parse(JSON.parse(String(props.inputs)).selectors)
    const { evidence } = await assembleGenerationEvidence({
      project: props.project,
      sources: selectors,
    })
    if (evidence.fingerprint !== props.run.draft.fingerprint)
      contentError({
        message: 'The development evidence changed. Review against the current sources.',
      })
    facts = evidence.facts
  }
  const packet =
    props.task === 'claims'
      ? { claims: props.run.draft.validation.claims, facts }
      : {
          original: props.run.draft.body,
          approved: content?.body,
          format: props.run.draft.strategy.format,
        }
  return { packet, content }
}
