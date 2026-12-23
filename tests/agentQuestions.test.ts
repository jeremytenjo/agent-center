import assert from 'node:assert/strict'
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { apply } from '../dsh-plugins/feature-context/index.js'
import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { createConversationRunner } from '../src/server/agents/conversationRunner/conversationRunner'
import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import { createAgentType } from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import { createAgentRunner } from '../src/server/agents/agentRunner/agentRunner'

import { createTempRepository } from './helpers/fixtures'

const waitFor = async (check: () => Promise<boolean>): Promise<void> => {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('Timed out waiting for the question bridge.')
}

test('the DSH question bridge forwards a question and returns the answer', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-question-bridge-test-'))
  const previous = process.env.AC_QUESTION_DIR
  process.env.AC_QUESTION_DIR = directory
  try {
    type QuestionHandler = (
      request: { agent?: unknown; signal?: AbortSignal; questions: unknown[] },
      next: () => Promise<unknown>,
    ) => Promise<unknown>
    let listener: QuestionHandler | undefined
    let section: { name: string; text: string } | undefined
    const previousFeature = {
      id: process.env.AC_FEATURE_ID,
      title: process.env.AC_FEATURE_TITLE,
      goal: process.env.AC_FEATURE_GOAL,
      agent: process.env.AC_AGENT_NAME,
    }
    process.env.AC_FEATURE_ID = 'sample-feature'
    process.env.AC_FEATURE_TITLE = 'Sample Feature'
    process.env.AC_FEATURE_GOAL = 'Users complete the workflow.'
    process.env.AC_AGENT_NAME = 'Planner'
    apply({
      systemPrompt: {
        section: (value) => {
          section = value
        },
      },
      on: (event: string, handler: QuestionHandler) => {
        assert.equal(event, 'user-questions/request')
        listener = handler
      },
    })
    assert.equal(section?.name, 'agent-center:feature-context')
    assert.match(section?.text ?? '', /Sample Feature" \(sample-feature\)/)
    assert.match(section?.text ?? '', /Users complete the workflow\./)
    assert.match(section?.text ?? '', /"Planner"/)
    if (previousFeature.id === undefined) delete process.env.AC_FEATURE_ID
    else process.env.AC_FEATURE_ID = previousFeature.id
    if (previousFeature.title === undefined) delete process.env.AC_FEATURE_TITLE
    else process.env.AC_FEATURE_TITLE = previousFeature.title
    if (previousFeature.goal === undefined) delete process.env.AC_FEATURE_GOAL
    else process.env.AC_FEATURE_GOAL = previousFeature.goal
    if (previousFeature.agent === undefined) delete process.env.AC_AGENT_NAME
    else process.env.AC_AGENT_NAME = previousFeature.agent
    assert.ok(listener)
    const request = {
      agent: {},
      signal: new AbortController().signal,
      questions: [
        { id: 'choice', question: 'Pick one', options: [{ label: 'A' }, { label: 'B' }] },
      ],
    }
    const pending = listener(request, async () => {
      throw new Error('The bridge should answer.')
    })
    let files: string[] = []
    await waitFor(async () => {
      files = (await readdir(directory)).filter((name) => name.startsWith('question-'))
      return files.length === 1
    })
    assert.equal(files.length, 1)
    const question = JSON.parse(await readFile(join(directory, files[0]), 'utf8')) as {
      id: string
      questions: unknown[]
    }
    assert.equal((question.questions[0] as { question: string }).question, 'Pick one')
    await writeFile(
      join(directory, `answer-${question.id}.json`),
      JSON.stringify({ answers: [{ id: 'choice', selected: ['B'] }] }),
      'utf8',
    )
    const answer = (await pending) as { answers: { id: string; selected: string[] }[] }
    assert.deepEqual(answer.answers, [{ id: 'choice', selected: ['B'] }])
  } finally {
    if (previous === undefined) delete process.env.AC_QUESTION_DIR
    else process.env.AC_QUESTION_DIR = previous
    await rm(directory, { recursive: true, force: true })
  }
})

const fakeDshQuestion = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const directory = process.env.AC_QUESTION_DIR
fs.writeFileSync(path.join(directory, 'question-test.json'), JSON.stringify({ id: 'test', questions: [{ id: 'choice', question: 'Pick a color', options: [{ label: 'Red' }, { label: 'Blue' }] }] }))
const timer = setInterval(() => {
  const answerFile = path.join(directory, 'answer-test.json')
  if (!fs.existsSync(answerFile)) return
  clearInterval(timer)
  const answer = JSON.parse(fs.readFileSync(answerFile, 'utf8'))
  console.log(JSON.stringify({ type: 'session', sessionId: 'question-session' }))
  console.log(JSON.stringify({ type: 'final', sessionId: 'question-session', reason: { kind: 'completed' }, text: JSON.stringify(answer) }))
}, 50)
`

test('a DeepSeek harness question is exposed and answered through the runner', async () => {
  const fixture = await createTempRepository()
  const dsh = join(fixture.root, 'fake-question-dsh')
  await writeFile(dsh, fakeDshQuestion)
  await chmod(dsh, 0o755)
  const previousKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-key'
  const runner = createAgentRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Question agent', modelId: 'deepseek-flash' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Question agent')
    assert.ok(agent)
    await runner.sendFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
      message: 'Ask me a question',
    })
    await waitFor(async () =>
      Boolean(
        (await runner.inspectFeature({ featureId: fixture.featureId, agentId: agent.id }))
          .question,
      ),
    )
    const conversation = await runner.inspectFeature({
      featureId: fixture.featureId,
      agentId: agent.id,
    })
    assert.equal(conversation.question?.id, 'test')
    assert.equal(
      (conversation.question?.questions[0] as { question: string } | undefined)?.question,
      'Pick a color',
    )
    await runner.answerQuestion({
      featureId: fixture.featureId,
      agentId: agent.id,
      questionId: 'test',
      answer: { answers: [{ id: 'choice', selected: ['Blue'] }] },
    })
    let storedAgentMessage = false
    await waitFor(async () => {
      const current = await runner.inspectFeature({
        featureId: fixture.featureId,
        agentId: agent.id,
      })
      const state = await readFeatureState({
        featureId: fixture.featureId,
        stateFile: fixture.stateFile,
      })
      const stored = state.state.featureAgents?.find(
        (candidate) => candidate.id === agent.id,
      )
      storedAgentMessage = Boolean(
        stored?.messages?.some(
          (message) => message.role === 'agent' && message.text.includes('Blue'),
        ),
      )
      return !current.question && !current.busy && storedAgentMessage
    })
    assert.equal(storedAgentMessage, true)
  } finally {
    delete process.env.DEEPSEEK_API_KEY
    if (previousKey !== undefined) process.env.DEEPSEEK_API_KEY = previousKey
    runner.close()
    await fixture.cleanup()
  }
})

test('a general DeepSeek conversation exposes and answers a question', async () => {
  const fixture = await createTempRepository()
  const dsh = join(fixture.root, 'fake-general-question-dsh')
  const id = 'abcdef12-1234-4234-8234-123456789012'
  await writeFile(
    dsh,
    fakeDshQuestion
      .replaceAll('test.json', `${id}.json`)
      .replace("id: 'test'", `id: '${id}'`),
  )
  await chmod(dsh, 0o755)
  const previousKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-key'
  const runner = createConversationRunner({ root: fixture.root, dshCommand: dsh })
  try {
    const created = await createAgentType({
      root: fixture.root,
      input: {
        name: 'Questions',
        systemPrompt: 'Ask.',
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'low',
      },
    })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: created.type.id },
    })
    await runner.send({ conversationId: conversation.id, message: 'Ask me a question' })
    await waitFor(async () =>
      Boolean((await runner.inspect({ conversationId: conversation.id })).question),
    )
    const inspected = await runner.inspect({ conversationId: conversation.id })
    assert.equal(inspected.question?.id, id)
    await assert.rejects(
      runner.answerQuestion({
        conversationId: conversation.id,
        questionId: '../unsafe',
        answer: {},
      }),
    )
    await runner.answerQuestion({
      conversationId: conversation.id,
      questionId: id,
      answer: { answers: [{ id: 'choice', selected: ['Blue'] }] },
    })
    await waitFor(async () =>
      (
        await runner.inspect({ conversationId: conversation.id })
      ).conversation.messages.some(
        (message) => message.role === 'agent' && message.text.includes('Blue'),
      ),
    )
  } finally {
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previousKey
    runner.close()
    await fixture.cleanup()
  }
})
