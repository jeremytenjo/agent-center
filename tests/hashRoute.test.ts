import assert from 'node:assert/strict'
import test from 'node:test'

import { parseHash } from '../src/utils/navigation/useHashRoute/useHashRoute'

test('former app-level Content Studio links open the project Content Studio', () => {
  const studio = { name: 'workspace', studioScope: 'active' }
  assert.deepEqual(parseHash('#/content-studio'), studio)
  assert.deepEqual(parseHash('#/workspace?studio=global'), studio)
  assert.deepEqual(parseHash('#/workspace?studio=active'), {
    name: 'workspace',
    studioScope: 'active',
  })
})

test('settings and agent type routes win over the agents root', () => {
  assert.deepEqual(parseHash('#/agent-center/settings/general'), {
    name: 'agent-settings',
    tab: 'general',
  })
  assert.deepEqual(parseHash('#/agent-center/settings/config'), {
    name: 'agent-settings',
    tab: 'config',
  })
  assert.deepEqual(parseHash('#/agent-center/settings/shortcuts'), {
    name: 'agent-settings',
    tab: 'shortcuts',
  })
  assert.deepEqual(parseHash('#/agent-center/settings/danger'), {
    name: 'agent-settings',
    tab: 'danger',
  })
  assert.deepEqual(parseHash('#/agent-center/agent-types'), { name: 'agent-types' })
  assert.deepEqual(parseHash('#/agent-center'), { name: 'features' })
  assert.deepEqual(parseHash('#/agents'), { name: 'agent-settings', tab: 'general' })
})

test('settings tabs keep their query params out of the route', () => {
  assert.deepEqual(parseHash('#/agent-center/settings/general?conversation=abc'), {
    name: 'agent-settings',
    tab: 'general',
  })
})

test('the projects screen opens the Agent Center settings', () => {
  assert.deepEqual(parseHash('#/settings/ai-providers'), {
    name: 'app-settings',
    tab: 'ai-providers',
  })
  assert.deepEqual(parseHash('#/settings'), { name: 'app-settings', tab: 'ai-providers' })
})

test('the debug settings tab opens and preserves each diagnostic section', () => {
  assert.deepEqual(parseHash('#/browser'), { name: 'browser' })
  assert.deepEqual(parseHash('#/email'), { name: 'email' })
  assert.deepEqual(parseHash('#/email/work-gmail'), {
    name: 'email',
    accountId: 'work-gmail',
  })
  assert.deepEqual(parseHash('#/settings/email'), { name: 'app-settings', tab: 'email' })
  assert.deepEqual(parseHash('#/personal-assistant/connections'), { name: 'email' })
  assert.deepEqual(parseHash('#/settings/computer-use'), {
    name: 'app-settings',
    tab: 'permissions',
  })
  assert.deepEqual(parseHash('#/settings/permissions'), {
    name: 'app-settings',
    tab: 'permissions',
  })
  assert.deepEqual(parseHash('#/settings/debug'), {
    name: 'app-settings',
    tab: 'debug',
    section: 'overview',
  })
  assert.deepEqual(parseHash('#/settings/debug/terminal-processes'), {
    name: 'app-settings',
    tab: 'debug',
    section: 'terminal-processes',
  })
  assert.deepEqual(parseHash('#/settings/debug/logs'), {
    name: 'app-settings',
    tab: 'debug',
    section: 'logs',
  })
  assert.deepEqual(parseHash('#/settings/debug/missing'), {
    name: 'app-settings',
    tab: 'debug',
    section: 'overview',
  })
})

test('the Content Studio settings tab opens its social accounts section', () => {
  assert.deepEqual(parseHash('#/settings/content-studio'), {
    name: 'app-settings',
    tab: 'content-studio',
    section: 'social-accounts',
  })
  assert.deepEqual(parseHash('#/settings/content-studio/social-accounts'), {
    name: 'app-settings',
    tab: 'content-studio',
    section: 'social-accounts',
  })
  assert.deepEqual(parseHash('#/settings/content-studio/portfolio'), {
    name: 'app-settings',
    tab: 'content-studio',
    section: 'portfolio',
  })
})

test('agent type pages route by id in a project and in Agent Center settings', () => {
  assert.deepEqual(parseHash('#/agent-center/agent-types'), { name: 'agent-types' })
  assert.deepEqual(parseHash('#/agent-center/agent-types/release-notes'), {
    name: 'agent-types',
    typeId: 'release-notes',
  })
  assert.deepEqual(parseHash('#/settings/agent-types/feature-agent'), {
    name: 'app-settings',
    tab: 'agent-types',
    typeId: 'feature-agent',
  })
  assert.deepEqual(parseHash('#/agent-center/agent-types/Not%20An%20Id'), {
    name: 'agent-types',
  })
})
