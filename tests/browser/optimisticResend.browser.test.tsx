import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'

import { OptimisticConversationMessage } from '../../src/modules/conversations/ui/ConversationMessage/OptimisticConversationMessage/OptimisticConversationMessage'

const message = {
  id: 'optimistic-1',
  text: 'update the pwa with the new agent type filter',
  baseline: 0,
  createdAt: '2026-12-20T00:18:07.000Z',
}

test('an unrecorded message has a Resend button beside Copy that sends it again', async () => {
  const onRetry = vi.fn()
  const screen = await render(
    <OptimisticConversationMessage
      message={message}
      compact
      onRetry={onRetry}
      onDelete={() => undefined}
    />,
  )
  const buttons = screen.getByRole('button').elements()
  const labels = buttons.map((button) => button.getAttribute('aria-label'))
  expect(labels.indexOf('Resend message')).toBe(labels.indexOf('Copy message') + 1)

  await screen.getByRole('button', { name: 'Resend message' }).click()
  expect(onRetry).toHaveBeenCalledWith(message)
})

test('Resend is disabled with the reason while it cannot run', async () => {
  const onRetry = vi.fn()
  const screen = await render(
    <OptimisticConversationMessage
      message={message}
      compact
      onRetry={onRetry}
      onDelete={() => undefined}
      resendBlockedReason='Already waiting to send'
    />,
  )
  await expect
    .element(screen.getByRole('button', { name: 'Resend message' }))
    .toBeDisabled()
  expect(onRetry).not.toHaveBeenCalled()
})
