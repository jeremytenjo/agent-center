import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { writeOpenQuestions } from '../src/core/features/updateOpenQuestions/updateOpenQuestions'
import {
  addOpenQuestion,
  answerOpenQuestion,
} from '../src/core/decisions/openQuestions/openQuestions'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { baseFeatureInput, createTempRepository } from './helpers/fixtures'

test('writes resolved open questions into discovery.ts without changing the rest of the file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-open-questions-'))
  const path = join(directory, 'discovery.ts')
  try {
    await writeFile(
      path,
      `export const discovery = {\n  problem: 'Existing problem.',\n  openQuestions: [\n    { id: 'Q-01', question: 'Which source?', status: 'open', blocking: false },\n  ],\n  nonGoals: ['None.'],\n}\n`,
      'utf8',
    )

    await writeOpenQuestions({
      featureDirectory: directory,
      questions: [
        {
          id: 'Q-01',
          question: 'Which source?',
          status: 'resolved',
          blocking: false,
          answer: 'In-app table.',
          resolvedBy: 'reviewer',
          resolvedAt: '2026-10-29T00:00:00.000Z',
        },
      ],
    })

    const source = await readFile(path, 'utf8')
    assert.match(source, /"status": "resolved"/)
    assert.match(source, /"answer": "In-app table."/)
    assert.match(source, /problem: 'Existing problem.'/)
    assert.match(source, /nonGoals: \['None.'\]/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('answers an open question in an inline feature.ts and validates the result', async () => {
  const fixture = await createTempRepository({
    approved: false,
    feature: baseFeatureInput({
      discovery: {
        ...baseFeatureInput().discovery!,
        openQuestions: [
          {
            id: 'Q-01',
            question: 'Which store owns the queue?',
            status: 'open',
            blocking: false,
          },
        ],
      },
    }),
  })
  try {
    const result = await answerOpenQuestion({
      root: fixture.root,
      featureId: fixture.featureId,
      questionId: 'Q-01',
      answer: 'Feature state owns the queue.',
      resolvedBy: 'Reviewer',
    })
    assert.ok(result.planVersion.startsWith('v1-'))
    const after = await loadFeatureBundle({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(after.feature.discovery.openQuestions[0]?.status, 'resolved')
    assert.equal(
      after.feature.discovery.openQuestions[0]?.answer,
      'Feature state owns the queue.',
    )
    const source = await readFile(
      join(fixture.root, 'features', fixture.featureId, 'feature.ts'),
      'utf8',
    )
    assert.match(source, /"status": "resolved"/)
    assert.match(source, /"problem":/)
  } finally {
    await fixture.cleanup()
  }
})

test('opening a question allocates the next id without answering it', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    const result = await addOpenQuestion({
      root: fixture.root,
      featureId: fixture.featureId,
      question: 'Which runtime should run the task?',
      blocking: true,
      author: { type: 'agent', id: 'Planner' },
    })
    assert.equal(result.questions.at(-1)?.id, 'Q-01')
    assert.equal(result.questions.at(-1)?.status, 'open')
  } finally {
    await fixture.cleanup()
  }
})
