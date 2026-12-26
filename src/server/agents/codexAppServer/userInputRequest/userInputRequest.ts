import { randomUUID } from 'node:crypto'

import type { CodexRpcMessage } from '../codexAppServer'

export const CODEX_USER_INPUT_METHOD = 'item/tool/requestUserInput'

export type PendingCodexQuestion = {
  id: string
  requestId: number | string
  questions: {
    id: string
    question: string
    header?: string
    options?: { label: string; description?: string }[]
    multiSelect?: boolean
  }[]
  createdAt: string
}

/** True when Codex app-server pauses to ask the person structured questions. */
export function isCodexUserInputRequest(props: { method: string }): boolean {
  return props.method === CODEX_USER_INPUT_METHOD
}

type RawCodexOption = { label?: unknown; description?: unknown }
type RawCodexQuestion = {
  id?: unknown
  header?: unknown
  question?: unknown
  options?: unknown
  multiSelect?: unknown
}

/** Converts a Codex `item/tool/requestUserInput` RPC request into a PendingCodexQuestion. */
export function codexPendingQuestion(props: {
  message: CodexRpcMessage & { id: number | string }
}): { question: PendingCodexQuestion | null } {
  const rawQuestions = props.message.params?.questions
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) return { question: null }

  const questions = rawQuestions
    .map((entry: RawCodexQuestion, index: number) => {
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
            .map((opt: RawCodexOption) => {
              const label = typeof opt?.label === 'string' ? opt.label.trim() : ''
              if (!label) return null
              const description =
                typeof opt?.description === 'string' && opt.description.trim()
                  ? opt.description.trim()
                  : undefined
              return { label, ...(description ? { description } : {}) }
            })
            .filter(
              (
                opt,
              ): opt is {
                label: string
                description?: string
              } => opt !== null,
            )
        : undefined
      return {
        id,
        question: text,
        ...(header ? { header } : {}),
        ...(options && options.length > 0 ? { options } : {}),
        ...(entry?.multiSelect === true ? { multiSelect: true } : {}),
      }
    })
    .filter((item): item is PendingCodexQuestion['questions'][number] => item !== null)

  if (questions.length === 0) return { question: null }
  return {
    question: {
      id: randomUUID(),
      requestId: props.message.id,
      questions,
      createdAt: new Date().toISOString(),
    },
  }
}

type GivenAnswer = { id?: unknown; selected?: unknown; custom?: unknown }

/** Converts Agent Center's question answer payload into Codex's `requestUserInput` result shape. */
export function codexUserInputResult(props: {
  question: PendingCodexQuestion
  answer: unknown
}): { result: { answers: Record<string, { answers: string[] }> } } {
  const given: GivenAnswer[] = Array.isArray(
    (props.answer as { answers?: unknown })?.answers,
  )
    ? (props.answer as { answers: GivenAnswer[] }).answers
    : []
  const answers: Record<string, { answers: string[] }> = {}

  props.question.questions.forEach((asked, index) => {
    const reply = given.find((entry) => entry?.id === asked.id) ?? given[index]
    const picks = Array.isArray(reply?.selected)
      ? reply.selected.filter((value): value is string => typeof value === 'string')
      : []
    const custom = typeof reply?.custom === 'string' ? reply.custom.trim() : ''
    const combined = [...picks, ...(custom ? [custom] : [])]
    answers[asked.id] = { answers: combined }
  })

  return { result: { answers } }
}

/** Strips internal RPC metadata before exposing a pending Codex question to the UI. */
export function toPublicPendingQuestion(props: {
  question: PendingCodexQuestion | null | undefined
}): { question: { id: string; questions: unknown[]; createdAt?: string } | null } {
  if (!props.question) return { question: null }
  return {
    question: {
      id: props.question.id,
      questions: props.question.questions,
      createdAt: props.question.createdAt,
    },
  }
}
