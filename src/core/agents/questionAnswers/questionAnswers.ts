import type { QuestionAnswerRecord } from '../../../schemas/agentType.schema'

type AskedItem = { id?: unknown; question?: unknown }
type GivenAnswer = { id?: unknown; selected?: unknown; custom?: unknown }

/**
 * What a human answered to an agent's pending questions, as the record the
 * conversation keeps: each question in the order asked with the picked labels
 * (joined by ", ") or the typed answer. An empty answer means it was skipped.
 * Runtimes receive the raw answer; this record is only for the thread and the
 * transcript.
 */
export function recordQuestionAnswers(props: {
  question: { questions: unknown[] }
  answer: unknown
}): { answers: QuestionAnswerRecord[]; text: string } {
  const given: GivenAnswer[] = Array.isArray((props.answer as any)?.answers)
    ? (props.answer as any).answers
    : []
  const answers = props.question.questions.slice(0, 10).map((raw, index) => {
    const asked = (raw ?? {}) as AskedItem
    const reply = given.find((entry) => entry?.id === asked.id) ?? given[index]
    const picks = Array.isArray(reply?.selected)
      ? reply.selected.filter((value): value is string => typeof value === 'string')
      : []
    const custom = typeof reply?.custom === 'string' ? reply.custom.trim() : ''
    return {
      question: String(asked.question ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 2_000),
      answer: [...picks, ...(custom ? [custom] : [])].join(', ').slice(0, 4_000),
    }
  })
  const text = answers
    .map(
      (entry, index) =>
        `Q${index + 1} · ${entry.question}\n${entry.answer ? `Answer: ${entry.answer}` : 'No answer'}`,
    )
    .join('\n\n')
  return { answers, text }
}
