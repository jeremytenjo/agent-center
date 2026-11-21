import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  listAgentModelSettings,
  setDefaultAgentEffort,
  setPlanningEffort,
} from '../src/core/agents/agentModelSettings/agentModelSettings'

test('desktop settings are shared across project roots and remain separate from project files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-global-settings-'))
  const previous = process.env.AGENT_CENTER_SETTINGS_ROOT
  const first = join(directory, 'first')
  const second = join(directory, 'second')
  try {
    await setDefaultAgentEffort({ root: first, effort: 'high' })
    process.env.AGENT_CENTER_SETTINGS_ROOT = join(directory, 'global')
    await setDefaultAgentEffort({ root: first, effort: 'low' })
    assert.equal((await listAgentModelSettings({ root: second })).defaultEffort, 'low')
    await setPlanningEffort({ root: second, effort: 'high' })
    assert.equal((await listAgentModelSettings({ root: first })).planningEffort, 'high')
    const file = join(directory, 'global', '.feature-manager', 'agent-models.json')
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    assert.equal(
      JSON.parse(
        await readFile(join(first, '.feature-manager', 'agent-models.json'), 'utf8'),
      ).defaultEffort,
      'high',
    )
  } finally {
    if (previous === undefined) delete process.env.AGENT_CENTER_SETTINGS_ROOT
    else process.env.AGENT_CENTER_SETTINGS_ROOT = previous
    await rm(directory, { recursive: true, force: true })
  }
})
