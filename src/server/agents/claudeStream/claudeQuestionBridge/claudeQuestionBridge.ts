import { randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const POLL_MS = 150
const TIMEOUT_MS = 30 * 60 * 1000

export type BridgedQuestionItem = {
  id: string
  question: string
  header?: string
  options?: { label: string; description?: string }[]
  multiSelect?: boolean
}

export type BridgedQuestion = {
  id: string
  questions: BridgedQuestionItem[]
  createdAt: string
}

const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Cancelled.'))
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new Error('Cancelled.'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/**
 * Writes a pending question file into a turn's `AC_QUESTION_DIR` and polls for
 * the matching answer file written by Agent Center's UI/API.
 */
export async function awaitQuestionFileAnswer(props: {
  directory: string
  question: BridgedQuestion
  signal?: AbortSignal
}): Promise<{ answer: unknown }> {
  await mkdir(props.directory, { recursive: true })
  const questionFile = join(props.directory, `question-${props.question.id}.json`)
  const answerFile = join(props.directory, `answer-${props.question.id}.json`)
  await writeFile(questionFile, JSON.stringify(props.question), 'utf8')
  const deadline = Date.now() + TIMEOUT_MS
  try {
    while (Date.now() < deadline) {
      if (props.signal?.aborted) {
        throw props.signal.reason ?? new Error('The question was cancelled.')
      }
      try {
        const raw = await readFile(answerFile, 'utf8')
        return { answer: JSON.parse(raw) }
      } catch {
        await wait(POLL_MS, props.signal)
      }
    }
    throw new Error('The question timed out before an answer arrived.')
  } finally {
    await unlink(answerFile).catch(() => undefined)
    await unlink(questionFile).catch(() => undefined)
  }
}

type RawOption = { label?: unknown; description?: unknown }
type RawQuestion = {
  id?: unknown
  question?: unknown
  header?: unknown
  options?: unknown
  multiSelect?: unknown
  is_multi_select?: unknown
}

/** Normalizes a provider's structured `questions` array into Agent Center's question shape. */
export function parseStructuredQuestions(props: { rawQuestions: unknown }): {
  question: BridgedQuestion | null
} {
  if (!Array.isArray(props.rawQuestions) || props.rawQuestions.length === 0) {
    return { question: null }
  }
  const questions = props.rawQuestions
    .map((entry: RawQuestion, index: number): BridgedQuestionItem | null => {
      const text = typeof entry?.question === 'string' ? entry.question.trim() : ''
      if (!text) return null
      const id =
        typeof entry?.id === 'string' && entry.id.trim()
          ? entry.id.trim()
          : `q-${index + 1}`
      const header =
        typeof entry?.header === 'string' && entry.header.trim()
          ? entry.header.trim()
          : undefined
      const options = Array.isArray(entry?.options)
        ? entry.options
            .map((opt: unknown): { label: string; description?: string } | null => {
              if (typeof opt === 'string' && opt.trim()) return { label: opt.trim() }
              const record = opt as RawOption | null
              const label = typeof record?.label === 'string' ? record.label.trim() : ''
              if (!label) return null
              const description =
                typeof record?.description === 'string' && record.description.trim()
                  ? record.description.trim()
                  : undefined
              return { label, ...(description ? { description } : {}) }
            })
            .filter((opt): opt is { label: string; description?: string } => opt !== null)
        : undefined
      const multiSelect = entry?.multiSelect === true || entry?.is_multi_select === true
      return {
        id,
        question: text,
        ...(header ? { header } : {}),
        ...(options && options.length > 0 ? { options } : {}),
        ...(multiSelect ? { multiSelect: true } : {}),
      }
    })
    .filter((item): item is BridgedQuestionItem => item !== null)

  if (questions.length === 0) return { question: null }
  return {
    question: {
      id: randomUUID(),
      questions,
      createdAt: new Date().toISOString(),
    },
  }
}

type GivenAnswer = { id?: unknown; selected?: unknown; custom?: unknown }

/** Formats Agent Center's answer payload into Claude Code's `AskUserQuestion` `answers` map. */
export function claudeAnswersMap(props: { question: BridgedQuestion; answer: unknown }): {
  answers: Record<string, string>
} {
  const given: GivenAnswer[] = Array.isArray(
    (props.answer as { answers?: unknown })?.answers,
  )
    ? (props.answer as { answers: GivenAnswer[] }).answers
    : []
  const answers: Record<string, string> = {}
  props.question.questions.forEach((asked, index) => {
    const reply = given.find((entry) => entry?.id === asked.id) ?? given[index]
    const picks = Array.isArray(reply?.selected)
      ? reply.selected.filter((value): value is string => typeof value === 'string')
      : []
    const custom = typeof reply?.custom === 'string' ? reply.custom.trim() : ''
    const combined = [...picks, ...(custom ? [custom] : [])].join(', ')
    if (combined) answers[asked.question] = combined
  })
  return { answers }
}

/** Builds a Claude Code `control_response` line allowing a tool call (optionally with updated input). */
export function formatClaudeAllowResponse(props: {
  requestId: string
  updatedInput?: Record<string, unknown>
}): { line: string } {
  return {
    line: JSON.stringify({
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: props.requestId,
        response: {
          behavior: 'allow',
          ...(props.updatedInput ? { updatedInput: props.updatedInput } : {}),
        },
      },
    }),
  }
}

/** Builds a Claude Code `control_response` line denying a tool call. */
export function formatClaudeDenyResponse(props: { requestId: string; message: string }): {
  line: string
} {
  return {
    line: JSON.stringify({
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: props.requestId,
        response: {
          behavior: 'deny',
          message: props.message,
        },
      },
    }),
  }
}

/**
 * Handles one Claude Code `control_request` over stream-json stdio.
 * `AskUserQuestion` is bridged through the turn's `AC_QUESTION_DIR` so the user
 * answers in Agent Center's `AgentQuestionCard`; other tools are auto-allowed.
 */
export async function handleClaudeControlRequest(props: {
  line: Record<string, any>
  directory: string
  writeLine: (line: string) => void
  signal?: AbortSignal
}): Promise<{ handled: boolean }> {
  if (props.line.type !== 'control_request') return { handled: false }
  const requestId = typeof props.line.request_id === 'string' ? props.line.request_id : ''
  const request = props.line.request as
    | { subtype?: unknown; tool_name?: unknown; input?: unknown }
    | undefined
  if (!requestId || request?.subtype !== 'can_use_tool') return { handled: true }

  const input =
    request.input && typeof request.input === 'object'
      ? (request.input as Record<string, unknown>)
      : {}

  if (request.tool_name !== 'AskUserQuestion') {
    props.writeLine(formatClaudeAllowResponse({ requestId, updatedInput: input }).line)
    return { handled: true }
  }

  const { question } = parseStructuredQuestions({ rawQuestions: input.questions })
  if (!question) {
    props.writeLine(
      formatClaudeDenyResponse({
        requestId,
        message: 'No valid questions were provided.',
      }).line,
    )
    return { handled: true }
  }

  try {
    const { answer } = await awaitQuestionFileAnswer({
      directory: props.directory,
      question,
      signal: props.signal,
    })
    const { answers } = claudeAnswersMap({ question, answer })
    props.writeLine(
      formatClaudeAllowResponse({
        requestId,
        updatedInput: { ...input, answers },
      }).line,
    )
  } catch (error) {
    props.writeLine(
      formatClaudeDenyResponse({
        requestId,
        message: error instanceof Error ? error.message : 'Question cancelled.',
      }).line,
    )
  }
  return { handled: true }
}
