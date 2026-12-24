import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { AgentQuestionCard } from '../../src/modules/conversations/ui/AgentQuestionCard/AgentQuestionCard'
import type { ConversationQuestion } from '../../src/modules/conversations/lib/useConversation/useConversation'

const question = {
  id: 'question-1',
  questions: [
    {
      id: 'q1',
      question: 'Which plan?',
      header: 'Plan',
      options: [{ label: 'Plan A' }, { label: 'Plan B' }],
    },
  ],
} as ConversationQuestion

/** A note being edited next to the agents rail, where a question card can appear. */
function Harness(props: { asking: boolean }) {
  return (
    <div className='flex gap-4 p-4'>
      <div
        role='textbox'
        aria-label='Note'
        contentEditable
        suppressContentEditableWarning
      >
        Draft
      </div>
      {props.asking ? (
        <AgentQuestionCard
          question={question}
          busy={false}
          error={null}
          onAnswer={() => undefined}
          autoFocus
        />
      ) : null}
    </div>
  )
}

test('a question card takes focus when nothing else holds it', async () => {
  const screen = await render(<Harness asking={false} />)
  await screen.rerender(<Harness asking />)
  await expect.element(screen.getByRole('radio', { name: /Plan A/ })).toHaveFocus()
})

test('a question card that appears while the person types leaves the caret in the note', async () => {
  const screen = await render(<Harness asking={false} />)
  const note = screen.getByRole('textbox', { name: 'Note' })
  ;(note.element() as HTMLElement).focus()
  await expect.element(note).toHaveFocus()
  await screen.rerender(<Harness asking />)
  await expect.element(screen.getByRole('radio', { name: /Plan A/ })).toBeVisible()
  await expect.element(note).toHaveFocus()
})
