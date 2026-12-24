import type { DatabaseSync } from 'node:sqlite'
import type { GenerationInput } from '../../../../../../../schemas/contentGeneration.schema'
import { writingContextInput } from '../../../../../../../schemas/writing.schema'
import type { ActivityProject } from '../../../../../../../core/activity/projectActivity/projectActivity'
import { createTextModel } from '../../../../../../../core/agents/runTextModel/runTextModel'
import { resolveWritingContext } from '../../../../writing/writingContext/writingContext'
import { contentError } from '../../../contentRepository/utils/contentFiles'
import type { prepareContentGeneration } from '../../prepareContentGeneration/prepareContentGeneration'

type Prepared = Awaited<ReturnType<typeof prepareContentGeneration>>

/**
 * The model to run. Before sending, it checks the model, the run and the
 * writing context are still the ones the person authorized.
 */
export function generationExecutor(props: {
  project: ActivityProject
  input: GenerationInput
  omitExamples?: boolean
  beforeExecute?: () => void
  prepared: Prepared
  database: DatabaseSync
  projectId: string
  id: string
}) {
  const { prepared, database, projectId, id } = props
  return createTextModel({
    root: props.project.repositoryRoot,
    modelId: props.input.modelId,
    beforeTransmit: (selected) => {
      props.beforeExecute?.()
      if (JSON.stringify(selected) !== JSON.stringify(prepared.modelInfo))
        contentError({
          message:
            'The execution model or account changed. Review the authorization again.',
        })
      const current = database
        .prepare(
          "SELECT 1 FROM content_generation_runs WHERE project_id = ? AND id = ? AND state = 'running'",
        )
        .get(projectId, id)
      if (!current)
        contentError({ message: 'Sources were invalidated before transmission.' })
      const live = resolveWritingContext({
        store: { database, project: props.project },
        input: writingContextInput.parse({
          ...props.input.writing,
          maxExamples: props.omitExamples ? 0 : 4,
          maxReferenceBytes: 8000,
        }),
      }).context
      if (JSON.stringify(live) !== JSON.stringify(prepared.context))
        contentError({
          message: 'Writing context changed before transmission. Inspect it again.',
        })
    },
  }).execute
}
