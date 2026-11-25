import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { buildAgentPrompt } from '../src/core/agents/agentPrompt/buildAgentPrompt'
import { generalAgentExclusion } from '../src/core/agents/agentProfiles/agentProfiles'

const repositoryRoot = join(import.meta.dirname, '..')

test('the general prompt excludes feature work', () => {
  const prompt = buildAgentPrompt({
    typeName: 'Release notes',
    typePrompt: 'Write release notes.',
    featuresPath: 'features',
  })
  assert.ok(prompt.includes(generalAgentExclusion({ featuresPath: 'features' })))
  assert.match(prompt, /not a Agent Center agent/)
  assert.match(prompt, /features\/\*\*/)
})

test('the repository routing scopes feature workflows to feature agents', async () => {
  const rootInstructions = await readFile(join(repositoryRoot, 'AGENTS.md'), 'utf8')
  assert.match(rootInstructions, /Agent types and conversations/)
  const profile = await readFile(
    join(repositoryRoot, 'agents', 'agent-center', 'AGENTS.md'),
    'utf8',
  )
  assert.match(profile, /Only an Agent Center run receives it/)
  assert.match(profile, /feature-implementation\/SKILL\.md/)
})
