import { randomUUID } from 'node:crypto'
import { type GenerationInput } from '../../../../../schemas/contentGeneration.schema'
import type { TextModel } from '../../../../../schemas/textModel.schema'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { contentError } from '../contentRepository/utils/contentFiles'
import { validateGeneratedClaims } from '../validateGeneratedClaims/validateGeneratedClaims'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'
import { prepareContentGeneration } from './prepareContentGeneration/prepareContentGeneration'
import { getRun } from './contentGenerationRuns/contentGenerationRuns'
import { claimGenerationRun } from './utils/claimGenerationRun/claimGenerationRun'
import { generationPrompt } from './utils/generationPrompt/generationPrompt'
import { generationExecutor } from './utils/generationExecutor/generationExecutor'
import { parseGenerationOutput } from './utils/parseGenerationOutput/parseGenerationOutput'
import { buildGeneratedDraft } from './utils/buildGeneratedDraft/buildGeneratedDraft'

export async function generateContentDraft(props: {
  project: ActivityProject
  input: GenerationInput
  authorizedKey: string
  authorizeModelUse: true
  model?: TextModel
  omitExamples?: boolean
  beforeExecute?: () => void
}) {
  if (props.authorizeModelUse !== true || readBoundFeature().featureId)
    contentError({
      message: 'Generation requires explicit installation-level model authorization.',
    })
  const prepared = await prepareContentGeneration(props)
  if (prepared.authorizationKey !== props.authorizedKey)
    contentError({
      message:
        'Generation inputs changed. Review the evidence and authorize the new inputs.',
    })
  if (prepared.context.requiresReview)
    contentError({
      message: 'Resolve the writing profile and strategy conflicts before generating.',
    })
  const projectId = props.project.projectId
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const jobKey = prepared.authorizationKey
  const id = randomUUID()
  const now = Date.now()
  const prior = claimGenerationRun({
    database,
    projectId,
    id,
    jobKey,
    now,
    prepared,
    input: props.input,
  })
  if (prior) {
    if (prior.state === 'running' || prior.state === 'saving')
      contentError({
        message:
          'An identical request is already running. Reopen its draft when it finishes.',
      })
    const found = getRun({ database, projectId, id: String(prior.id) })
    return {
      draft: found.draft,
      reused: true,
      contentId: found.row.content_id ?? undefined,
    }
  }
  const prompt = generationPrompt({ payload: prepared.payload })
  const heartbeat = setInterval(() => {
    try {
      database
        .prepare(
          "UPDATE content_generation_runs SET updated_at = ? WHERE project_id = ? AND id = ? AND state = 'running'",
        )
        .run(Date.now(), projectId, id)
    } catch {
      // The completion check still verifies the durable job lease.
    }
  }, 30_000)
  heartbeat.unref()
  let metrics: Record<string, string | number | undefined> = {
    inputBytes: Buffer.byteLength(prompt),
  }
  try {
    props.beforeExecute?.()
    const execute =
      props.model ?? generationExecutor({ ...props, prepared, database, projectId, id })
    const result = await execute({ prompt })
    metrics = {
      ...metrics,
      model: result.model,
      provider: result.provider,
      mechanism: result.mechanism,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      cachedTokens: result.cachedTokens,
      outputBytes: Buffer.byteLength(result.text),
      durationMs: Date.now() - now,
    }
    const { output } = parseGenerationOutput({ text: result.text })
    const validationStarted = performance.now()
    const validation = validateGeneratedClaims({
      output,
      facts: prepared.evidence.facts,
    })
    metrics.validationMs = performance.now() - validationStarted
    const current = await prepareContentGeneration(props)
    if (current.authorizationKey !== jobKey)
      contentError({
        message:
          'Evidence or writing configuration changed during generation. Review the new inputs.',
      })
    const draft = buildGeneratedDraft({
      id,
      input: props.input,
      prepared,
      output,
      validation,
    })
    props.beforeExecute?.()
    const changed = database
      .prepare(`
      UPDATE content_generation_runs SET state = 'draft', updated_at = ?, result = ?, metrics = ?
      WHERE project_id = ? AND id = ? AND state = 'running'
    `)
      .run(
        Date.now(),
        JSON.stringify(draft),
        JSON.stringify(metrics),
        projectId,
        id,
      ).changes
    if (!changed)
      contentError({
        message: 'This generation was invalidated while the model was running.',
      })
    return { draft, reused: false }
  } catch (error) {
    database
      .prepare(`
      UPDATE content_generation_runs SET state = 'failed', updated_at = ?, metrics = ?, inputs = '{}'
      WHERE project_id = ? AND id = ? AND state = 'running'
    `)
      .run(
        Date.now(),
        JSON.stringify({ ...metrics, durationMs: Date.now() - now }),
        projectId,
        id,
      )
    throw error
  } finally {
    clearInterval(heartbeat)
  }
}
