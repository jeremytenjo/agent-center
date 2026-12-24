import { afterEach, expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { ConversationAlerts } from '../../src/modules/conversations/ui/AgentConversationPane/ConversationAlerts/ConversationAlerts'
import { claudeSignInRequiredMessage } from '../../src/modules/projectSetup/core/providerSetupSteps/providerSetupSteps'

afterEach(() => {
  window.location.hash = ''
})

test('a signed-out provider error links to General settings', async () => {
  window.location.hash = '#/agent-center?conversation=c1'
  const screen = await render(
    <ConversationAlerts
      lastError={claudeSignInRequiredMessage}
      runtimeError={null}
      onOpenSettings={() => undefined}
      errors={['Something unrelated failed.']}
    />,
  )
  await expect.element(screen.getByText(claudeSignInRequiredMessage)).toBeVisible()
  const link = screen.getByRole('link', { name: 'Open General settings' })
  await expect.element(link).toHaveAttribute('href', '#/agent-center/settings/general')
  // An error that names no page gets no link.
  await expect.element(screen.getByText('Something unrelated failed.')).toBeVisible()
  expect(screen.getByRole('link').elements()).toHaveLength(1)
  await link.click()
  // The open conversation stays in the URL.
  expect(window.location.hash).toBe('#/agent-center/settings/general?conversation=c1')
})
