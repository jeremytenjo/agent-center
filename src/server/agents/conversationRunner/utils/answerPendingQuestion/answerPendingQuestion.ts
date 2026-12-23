import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { appendAgentConversationMessages } from '../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { recordQuestionAnswers } from '../../../../../core/agents/questionAnswers/questionAnswers'
import type { ConversationHandoffMarker } from '../../../../../schemas/handoff.schema'
import type { PendingQuestion } from '../../conversationRunnerTypes'

export type AnswerQuestionArgs = {
  conversationId: string
  questionId: string
  answer: unknown
  /** Set when the Manager answers through a handoff clarification; the thread says so. */
  handoff?: ConversationHandoffMarker
}

/**
 * Hands an answer to the exact provider question that is pending, then keeps
 * what was asked and answered in the thread. The answer file is written
 * exclusively, so when the user and a Manager answer at once only the first
 * reaches the runtime and the other fails.
 */
export async function answerPendingQuestion(props: {
  root: string
  args: AnswerQuestionArgs
  directory: string | undefined
  question: PendingQuestion | null
  activitySession: Parameters<
    typeof appendAgentConversationMessages
  >[0]['activitySession']
  enqueueSettle: <T>(operation: () => Promise<T>) => Promise<T>
}): Promise<{ ok: true }> {
  const { args, directory, question } = props
  if (
    !directory ||
    !question ||
    question.id !== args.questionId ||
    !/^[a-f0-9-]+$/.test(args.questionId)
  )
    throw new Error('This question is no longer pending.')
  await writeFile(
    join(directory, `answer-${args.questionId}.json`),
    JSON.stringify(args.answer),
    { encoding: 'utf8', flag: 'wx' },
  ).catch(() => {
    throw new Error('This question was already answered.')
  })
  const record = recordQuestionAnswers({ question, answer: args.answer })
  await props
    .enqueueSettle(() =>
      appendAgentConversationMessages({
        root: props.root,
        id: args.conversationId,
        activitySession: props.activitySession,
        messages: [
          { role: 'user', ...record, ...(args.handoff && { handoff: args.handoff }) },
        ],
      }),
    )
    .catch(() => undefined)
  return { ok: true }
}
