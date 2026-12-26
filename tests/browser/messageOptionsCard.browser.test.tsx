import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import { parseMessageOptions } from '../../src/modules/conversations/lib/parseMessageOptions/parseMessageOptions'
import { MessageOptionsCard } from '../../src/modules/conversations/ui/ConversationMessage/MessageOptionsCard/MessageOptionsCard'

const samplePrompt = [
  'Storm Battle already has a working Server Authority vehicle simulation. How do you want to use the Racing Template?',
  '',
  '- [1] (Recommended) Keep our M1 Server Authority simulation and bring in visuals',
  '- [2] Replace our M1 vehicle physics with the chassis controller',
  '- [3] Open the Racing Template in Studio as a separate prototype first',
].join('\n')

test('selects multiple checklist options plus Other and submits a formatted reply', async () => {
  const onSubmit = vi.fn()
  const parsed = parseMessageOptions({ text: samplePrompt }).options!
  const screen = await render(<MessageOptionsCard parsed={parsed} onSubmit={onSubmit} />)

  const continueButton = screen.getByRole('button', { name: /Continue/ })
  await expect.element(continueButton).toBeDisabled()
  await expect.element(screen.getByText('Recommended')).toBeVisible()

  await userEvent.click(screen.getByText(/Keep our M1 Server Authority simulation/))
  await expect.element(screen.getByText('1 option selected')).toBeVisible()
  await expect.element(continueButton).toBeEnabled()

  await userEvent.click(screen.getByText(/Open the Racing Template in Studio/))
  await expect.element(screen.getByText('2 options selected')).toBeVisible()

  await userEvent.click(screen.getByText('Other'))
  const otherInput = screen.getByRole('textbox', { name: 'Other option' })
  await expect.element(otherInput).toBeVisible()
  await userEvent.fill(otherInput, 'Keep existing tests green')
  await expect.element(screen.getByText('3 options selected')).toBeVisible()

  await userEvent.click(continueButton)
  expect(onSubmit).toHaveBeenCalledWith(
    [
      '- [1] Keep our M1 Server Authority simulation and bring in visuals',
      '- [3] Open the Racing Template in Studio as a separate prototype first',
      '- Other: Keep existing tests green',
    ].join('\n'),
  )
})
