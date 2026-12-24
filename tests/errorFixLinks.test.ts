import assert from 'node:assert/strict'
import test from 'node:test'

import { errorFixLinks } from '../src/utils/navigation/errorFixLinks/errorFixLinks'
import {
  aiProviderRequiredMessage,
  claudeSignInRequiredMessage,
  codexSignInRequiredMessage,
} from '../src/modules/projectSetup/core/providerSetupSteps/providerSetupSteps'

const hrefs = (message: string | null) =>
  errorFixLinks({ message }).links.map((link) => link.href)

test('provider sign-in errors link to General settings only', () => {
  for (const message of [
    claudeSignInRequiredMessage,
    codexSignInRequiredMessage,
    aiProviderRequiredMessage,
  ])
    assert.deepEqual(hrefs(message), ['#/agent-center/settings/general'])
})

test('errors that name a settings page link to it', () => {
  assert.deepEqual(hrefs('Choose an enabled model from Agent Center settings.'), [
    '#/settings/ai-providers',
  ])
  assert.deepEqual(hrefs('Choose an enabled model in AI Providers settings.'), [
    '#/settings/ai-providers',
  ])
  assert.deepEqual(
    hrefs('Choose an enabled model for the email agent in Settings, Email.'),
    ['#/settings/email'],
  )
  assert.deepEqual(
    hrefs('Fix agent-center.config.ts in Project settings before starting the preview.'),
    ['#/agent-center/settings/general', '#/agent-center/settings/config'],
  )
})

test('errors that name no page get no links', () => {
  assert.deepEqual(hrefs('Request failed with status 500'), [])
  assert.deepEqual(hrefs(null), [])
})
