import assert from 'node:assert/strict'
import test from 'node:test'
import {
  consolidationFixtures,
  extractionFixtures,
} from '../scripts/evaluateKnowledge/fixtures'
import type { KnowledgeInput } from '../src/core/knowledge/processKnowledge/utils/knowledgeInputs'
import {
  prepareKnowledgeBatch,
  validateKnowledgeCitations,
} from '../src/core/knowledge/processKnowledge/utils/prepareKnowledgeBatch'
import { knowledgeModelOutputSchema } from '../src/schemas/knowledge.schema'

test('filters routine agent replies while preserving user decisions, source order and old decisions', () => {
  const planningSource = extractionFixtures[0]!.sources[0]!
  const shortUser: KnowledgeInput = {
    id: 'short-user',
    text: 'Sounds good.',
    sources: [planningSource],
    privateInputs: [],
  }
  const batch = prepareKnowledgeBatch({
    operation: 'extraction',
    candidates: [
      ...extractionFixtures,
      shortUser,
      {
        ...extractionFixtures[0]!,
        id: 'repeated-request',
        sources: [...extractionFixtures[0]!.sources],
      },
      { ...extractionFixtures[0]!, id: 'exact-repeat' },
    ],
  })
  const inputs = batch.inputs.map((input) => input.id)
  assert.ok(inputs.includes('short-user'))
  assert.ok(!inputs.includes('routine-ack'))
  assert.ok(!inputs.includes('exact-repeat'))
  assert.ok(inputs.indexOf('short-user') < inputs.indexOf('external-repro'))
  assert.equal(batch.filtered.length, 2)
  const consolidated = prepareKnowledgeBatch({
    operation: 'consolidation',
    candidates: consolidationFixtures,
  })
  assert.ok(consolidated.inputs.some((input) => input.id === 'superseded'))
  assert.ok(consolidated.inputs.some((input) => input.id === 'unresolved'))
})

test('requires a verbatim passage in the specific source window and enforces model schema', () => {
  const input = extractionFixtures[0]!
  const inputs = new Map([[input.id, input]])
  const quote = 'Make import retries idempotent'
  assert.equal(
    validateKnowledgeCitations({ inputs, citations: [{ sourceId: input.id, quote }] })
      .cited.length,
    1,
  )
  assert.throws(
    () =>
      validateKnowledgeCitations({
        inputs,
        citations: [{ sourceId: input.id, quote: 'Revision f00d was deployed.' }],
      }),
    /outside its supplied evidence/,
  )
  assert.throws(
    () =>
      validateKnowledgeCitations({
        inputs,
        citations: [{ sourceId: 'other-source', quote }],
      }),
    /outside the batch/,
  )
  assert.equal(
    knowledgeModelOutputSchema.safeParse({
      claims: [
        {
          type: 'decision',
          title: 'Approval',
          description: 'This decision was accepted.',
          interpretation: 'approval',
          confidence: 'high',
          citations: [{ sourceId: input.id, quote }],
        },
      ],
    }).success,
    false,
  )
})

test('uses token-budget proxies and keeps an adjacent request and reply together', () => {
  const source = extractionFixtures[0]!.sources[0]!
  const oversized: KnowledgeInput = {
    id: 'oversized',
    text: '\u0001'.repeat(2500) + ' Final evidence',
    sources: [source],
    privateInputs: [],
  }
  const first = prepareKnowledgeBatch({
    operation: 'extraction',
    candidates: [oversized],
    inputBudget: 7000,
  })
  assert.ok(Buffer.byteLength(first.prompt) <= 7000)
  assert.match(first.inputs[0]!.text, /Final evidence/)
  assert.equal(first.inputs[0]!.sources[0]!.completeness, 'truncated')

  const earlier = Array.from({ length: 47 }, (_, index): KnowledgeInput => ({
    id: 'previous-' + index,
    text: 'Completed note ' + index,
    privateInputs: [],
    sources: [{ ...source, role: 'agent' }],
  }))
  const user = extractionFixtures[0]!
  const reply = extractionFixtures[1]!
  const paired = prepareKnowledgeBatch({
    operation: 'extraction',
    candidates: [...earlier, user, reply],
  })
  assert.equal(paired.inputs.length, 47)
  assert.equal(paired.more, true)
  assert.ok(!paired.inputs.some((input) => input.id === user.id))
})
