import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  CODEX_USER_INPUT_METHOD,
  codexPendingQuestion,
  codexUserInputResult,
  isCodexUserInputRequest,
  toPublicPendingQuestion,
} from '../src/server/agents/codexAppServer/userInputRequest/userInputRequest'
import {
  handleClaudeControlRequest,
  parseStructuredQuestions,
} from '../src/server/agents/claudeStream/claudeQuestionBridge/claudeQuestionBridge'
import { handleAntigravityLine } from '../src/core/agents/startAntigravity/utils/handleAntigravityLine/handleAntigravityLine'

const waitFor = async (check: () => Promise<boolean>): Promise<void> => {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
  throw new Error('Timed out waiting for condition.')
}

test('Codex item/tool/requestUserInput parses questions and formats answers', () => {
  assert.equal(isCodexUserInputRequest({ method: CODEX_USER_INPUT_METHOD }), true)
  assert.equal(
    isCodexUserInputRequest({ method: 'item/commandExecution/requestApproval' }),
    false,
  )

  const { question } = codexPendingQuestion({
    message: {
      id: 42,
      method: CODEX_USER_INPUT_METHOD,
      params: {
        questions: [
          {
            id: 'approach',
            header: 'Approach',
            question: 'How should we proceed?',
            options: [
              { label: '(Recommended) Keep existing', description: 'Preserves tests' },
              { label: 'Rewrite', description: 'Clean slate' },
            ],
          },
        ],
      },
    },
  })
  assert.ok(question)
  assert.equal(question.requestId, 42)
  assert.equal(question.questions.length, 1)
  assert.equal(question.questions[0].id, 'approach')
  assert.equal(question.questions[0].options?.length, 2)

  const pub = toPublicPendingQuestion({ question }).question
  assert.ok(pub)
  assert.equal('requestId' in pub, false)

  const { result } = codexUserInputResult({
    question,
    answer: {
      answers: [
        {
          id: 'approach',
          selected: ['(Recommended) Keep existing'],
          custom: 'With tests',
        },
      ],
    },
  })
  assert.deepEqual(result, {
    answers: {
      approach: { answers: ['(Recommended) Keep existing', 'With tests'] },
    },
  })
})

test('Claude control_request auto-allows regular tools and bridges AskUserQuestion via AC_QUESTION_DIR', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-claude-question-test-'))
  try {
    const written: string[] = []
    const writeLine = (line: string) => {
      written.push(line)
    }

    // Regular tool is immediately allowed.
    const regular = await handleClaudeControlRequest({
      line: {
        type: 'control_request',
        request_id: 'req-bash',
        request: {
          subtype: 'can_use_tool',
          tool_name: 'Bash',
          input: { command: 'ls' },
        },
      },
      directory,
      writeLine,
    })
    assert.equal(regular.handled, true)
    assert.equal(written.length, 1)
    assert.equal(JSON.parse(written[0]).response.response.behavior, 'allow')

    // AskUserQuestion writes a question file and waits for the answer file.
    const pending = handleClaudeControlRequest({
      line: {
        type: 'control_request',
        request_id: 'req-ask',
        request: {
          subtype: 'can_use_tool',
          tool_name: 'AskUserQuestion',
          input: {
            questions: [
              {
                question: 'Which approach?',
                header: 'Approach',
                options: [
                  { label: 'Option A', description: 'Fast' },
                  { label: 'Option B', description: 'Thorough' },
                ],
                multiSelect: true,
              },
            ],
          },
        },
      },
      directory,
      writeLine,
    })

    let files: string[] = []
    await waitFor(async () => {
      files = (await readdir(directory)).filter((name) => name.startsWith('question-'))
      return files.length === 1
    })
    const asked = JSON.parse(await readFile(join(directory, files[0]), 'utf8')) as {
      id: string
      questions: { id: string; question: string; multiSelect?: boolean }[]
    }
    assert.equal(asked.questions[0].question, 'Which approach?')
    assert.equal(asked.questions[0].multiSelect, true)

    await writeFile(
      join(directory, `answer-${asked.id}.json`),
      JSON.stringify({
        answers: [{ id: asked.questions[0].id, selected: ['Option A', 'Option B'] }],
      }),
      'utf8',
    )

    await pending
    assert.equal(written.length, 2)
    const response = JSON.parse(written[1])
    assert.equal(response.response.request_id, 'req-ask')
    assert.equal(response.response.response.behavior, 'allow')
    assert.deepEqual(response.response.response.updatedInput.answers, {
      'Which approach?': 'Option A, Option B',
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('Antigravity ACP line handler bridges question requests to onQuestion and rejects unknown methods', async () => {
  const sent: Record<string, unknown>[] = []
  const state = { activeSessionId: 'sess-1', closed: undefined, stopping: false }

  handleAntigravityLine({
    line: JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method: 'session/ask_question',
      params: {
        sessionId: 'sess-1',
        questions: [
          {
            question: 'Pick one?',
            options: ['(Recommended) First', 'Second'],
            is_multi_select: true,
          },
        ],
      },
    }),
    state,
    processId: 'proc-1',
    pending: new Map(),
    permissions: new Map(),
    send: (msg) => sent.push(msg),
    respondToApproval: () => ({ answered: false }),
    onQuestion: async (request) => {
      const { question } = parseStructuredQuestions({ rawQuestions: request.questions })
      assert.ok(question)
      assert.equal(question.questions[0].multiSelect, true)
      assert.equal(question.questions[0].options?.[0].label, '(Recommended) First')
      return {
        answers: [{ id: question.questions[0].id, selected: ['(Recommended) First'] }],
      }
    },
  })

  await waitFor(async () => sent.length === 1)
  assert.equal(sent[0].id, 7)
  assert.ok(sent[0].result)

  // Unknown method without questions still gets -32601.
  handleAntigravityLine({
    line: JSON.stringify({
      jsonrpc: '2.0',
      id: 8,
      method: 'session/unknown_method',
      params: {},
    }),
    state,
    processId: 'proc-1',
    pending: new Map(),
    permissions: new Map(),
    send: (msg) => sent.push(msg),
    respondToApproval: () => ({ answered: false }),
  })
  assert.equal(sent.length, 2)
  assert.deepEqual((sent[1] as { error: { code: number } }).error.code, -32601)
})
