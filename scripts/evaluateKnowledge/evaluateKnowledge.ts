import { createTextModel } from '../../src/core/agents/runTextModel/runTextModel'
import {
  knowledgeInstructionsVersion,
  prepareKnowledgeBatch,
  validateKnowledgeCitations,
} from '../../src/core/knowledge/processKnowledge/utils/prepareKnowledgeBatch'
import { knowledgeModelOutputSchema } from '../../src/schemas/knowledge.schema'
import { consolidationFixtures, expectedKnowledge, extractionFixtures } from './fixtures'

const modelId = process.argv[2]
if (!modelId || !process.argv.includes('--authorize-synthetic-subscription-run'))
  throw new Error(
    'Supply a configured CLI model ID and --authorize-synthetic-subscription-run. Only built-in synthetic fixtures are sent.',
  )

const { execute } = createTextModel({
  root: process.cwd(),
  modelId,
  authenticatedOnly: true,
})
const operations = ['extraction', 'consolidation'] as const

for (const operation of operations) {
  const batch = prepareKnowledgeBatch({
    operation,
    candidates: operation === 'extraction' ? extractionFixtures : consolidationFixtures,
  })
  const started = performance.now()
  let usage: Record<string, unknown> = {}
  try {
    const result = await execute({ prompt: batch.prompt })
    usage = {
      model: result.model,
      provider: result.provider,
      mechanism: result.mechanism,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      cachedTokens: result.cachedTokens,
    }
    const { claims } = knowledgeModelOutputSchema.parse(
      JSON.parse(
        result.text
          .trim()
          .replace(/^\x60\x60\x60(?:json)?\s*\n([\s\S]*?)\n\x60\x60\x60$/i, '$1'),
      ),
    )
    const inputById = new Map(batch.inputs.map((input) => [input.id, input]))
    const reviewed = claims.map((claim) => {
      try {
        validateKnowledgeCitations({ citations: claim.citations, inputs: inputById })
        return { ...claim, verbatimCitations: true }
      } catch {
        return { ...claim, verbatimCitations: false }
      }
    })
    console.log(
      JSON.stringify(
        {
          instructionVersion: knowledgeInstructionsVersion,
          operation,
          model: result.model,
          provider: result.provider,
          mechanism: result.mechanism,
          modelCalls: 1,
          durationMs: Math.round(performance.now() - started),
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          cachedTokens: result.cachedTokens,
          inputBytes: Buffer.byteLength(batch.prompt),
          expected: expectedKnowledge[operation],
          claims: reviewed,
        },
        null,
        2,
      ),
    )
    if (reviewed.some((claim) => !claim.verbatimCitations)) process.exitCode = 1
  } catch (error) {
    console.error(
      JSON.stringify({
        operation,
        durationMs: Math.round(performance.now() - started),
        error: String(error),
        ...usage,
      }),
    )
    process.exitCode = 1
  }
}
