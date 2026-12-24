import { z } from 'zod'
import { writingPreferenceInput } from '../../../../../schemas/writing.schema'
import {
  activityKey,
  type ActivityProject,
} from '../../../../../core/activity/projectActivity/projectActivity'
import { createTextModel } from '../../../../../core/agents/runTextModel/runTextModel'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { checkWritingCredentials } from '../../writing/checkWritingCredentials/checkWritingCredentials'
import { loadContent } from '../contentIndex/contentIndex'
import { contentError } from '../contentRepository/utils/contentFiles'
import { readContentGeneration } from '../generateContentDraft/saveContentGeneration/saveContentGeneration'
import { reviewPacket } from './utils/reviewPacket/reviewPacket'
import { reviewPrompt } from './utils/reviewPrompt/reviewPrompt'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

const claimNotes = z.strictObject({
  notes: z
    .array(
      z.strictObject({
        claim: z.number().int().nonnegative().max(24),
        note: z.string().min(1).max(500),
      }),
    )
    .max(25),
})
const preferenceNotes = z.strictObject({
  suggestions: z.array(writingPreferenceInput).max(4),
})

export async function reviewGeneratedContent(props: {
  project: ActivityProject
  id: string
  modelId: string
  authorizeModelUse: true
  task: 'claims' | 'stylistic-feedback'
  contentId?: string
  expected?: string
}) {
  if (props.authorizeModelUse !== true || readBoundFeature().featureId)
    contentError({
      message:
        'Model review requires explicit authorization in an installation-level session.',
    })
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const run = readContentGeneration({ project: props.project, id: props.id })
  const generationKey = [props.project.projectId, props.id] as const
  const inputData = () =>
    database
      .prepare(`
    SELECT inputs, result, metrics FROM content_generation_runs WHERE project_id = ? AND id = ? AND result IS NOT NULL
  `)
      .get(...generationKey)
  const input = inputData()
  if (!input) contentError({ message: 'The generation was invalidated.' })
  const { packet, content } = await reviewPacket({
    project: props.project,
    task: props.task,
    contentId: props.contentId,
    expected: props.expected,
    run,
    inputs: input.inputs,
  })
  checkWritingCredentials({ value: packet })
  const text = JSON.stringify(packet)
  if (Buffer.byteLength(text) > 96 * 1024)
    contentError({ message: 'The review material exceeds 96 KiB.' })
  const jobKey = activityKey({
    parts: ['editorial-review-v1', props.task, props.modelId, text],
  })
  const prior = database
    .prepare(`
    SELECT review_json FROM content_generation_reviews
    WHERE project_id = ? AND generation_id = ? AND job_key = ?
  `)
    .get(...generationKey, jobKey)
  if (prior?.review_json)
    return JSON.parse(String(prior.review_json)) as {
      review: z.output<typeof claimNotes> | z.output<typeof preferenceNotes>
      metrics: Record<string, unknown>
    }
  if (!inputData())
    contentError({ message: 'The generation was invalidated before model review.' })
  const reserve = database
    .prepare(`
    INSERT INTO content_generation_reviews VALUES (?, ?, ?, ?, NULL)
    ON CONFLICT(project_id, generation_id, job_key) DO UPDATE SET started_at = excluded.started_at
    WHERE review_json IS NULL AND started_at < ?
  `)
    .run(...generationKey, jobKey, Date.now(), Date.now() - 120_000)
  if (!reserve.changes) contentError({ message: 'This review is already running.' })
  const prompt = reviewPrompt({ task: props.task, text })
  const started = performance.now()
  try {
    const { execute } = createTextModel({
      root: props.project.repositoryRoot,
      modelId: props.modelId,
      beforeTransmit: () => {
        if (inputData()?.result !== input.result)
          contentError({ message: 'The generation was invalidated before transmission.' })
      },
    })
    const result = await execute({ prompt })
    const parsed: unknown = JSON.parse(
      result.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''),
    )
    const review =
      props.task === 'claims' ? claimNotes.parse(parsed) : preferenceNotes.parse(parsed)
    checkWritingCredentials({ value: review })
    if (content && props.contentId) {
      const current = (await loadContent({ project: props.project, id: props.contentId }))
        .entry
      if (current.token !== props.expected)
        contentError({ message: 'The approved entry changed during review.' })
    }
    if (inputData()?.result !== input.result)
      contentError({ message: 'The generation was invalidated during model review.' })
    const metrics = {
      model: result.model,
      provider: result.provider,
      mechanism: result.mechanism,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      cachedTokens: result.cachedTokens,
      inputBytes: Buffer.byteLength(prompt),
      outputBytes: Buffer.byteLength(result.text),
      durationMs: performance.now() - started,
    }
    const changed = database
      .prepare(`
      UPDATE content_generation_reviews SET review_json = ? WHERE project_id = ?
      AND generation_id = ? AND job_key = ?
      AND EXISTS (SELECT 1 FROM content_generation_runs WHERE project_id = ?
        AND id = ? AND result IS NOT NULL)
    `)
      .run(
        JSON.stringify({ review, metrics }),
        ...generationKey,
        jobKey,
        ...generationKey,
      )
    if (!changed.changes)
      contentError({ message: 'The generation was invalidated during model review.' })
    return { review, metrics }
  } catch (error) {
    database
      .prepare(`
      DELETE FROM content_generation_reviews WHERE project_id = ? AND generation_id = ? AND job_key = ? AND review_json IS NULL
    `)
      .run(...generationKey, jobKey)
    throw error
  }
}
