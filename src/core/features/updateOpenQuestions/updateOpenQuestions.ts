import type { OpenQuestion } from '../../../schemas/discovery.schema'
import { applyFeatureEdit } from '../applyFeatureEdit/applyFeatureEdit'

/**
 * Kept as the narrow entry point used by the question API. The actual source
 * rewrite is layout-aware so inline and split feature definitions both work.
 */
export async function writeOpenQuestions(props: {
  featureDirectory: string
  questions: OpenQuestion[]
}): Promise<{ path: string; previousSource: string }> {
  const result = await applyFeatureEdit({
    featureDirectory: props.featureDirectory,
    property: 'openQuestions',
    value: props.questions,
  })
  return { path: result.path, previousSource: result.previousSource }
}
