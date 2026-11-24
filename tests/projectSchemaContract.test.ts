import assert from 'node:assert/strict'
import test from 'node:test'

import type { z } from 'zod'

import type { ProjectConfigInput } from '../packages/schemas/define'
import { defineAgentCenterConfig } from '../src/schemas/define'
import { projectConfigSchema } from '../src/schemas/projectConfig.schema'

type SchemaInput = z.input<typeof projectConfigSchema>

/**
 * Compile-time guard: the public contract projects import and the Zod schema
 * Agent Center validates must accept the same config shape. Typecheck fails
 * here when either side changes without the other.
 */
const toContract = (props: SchemaInput): ProjectConfigInput => props
const toSchema = (props: ProjectConfigInput): SchemaInput => props

test('the public contract matches the validated config schema', () => {
  const config = defineAgentCenterConfig({
    preview: { npmScript: 'dev', env: { APP_MODE: 'development' } },
    features: { path: 'features' },
    workspaces: { agentWorktrees: true },
  })
  assert.equal(config.preview?.npmScript, 'dev')
  assert.deepEqual(toContract({ preview: { npmScript: 'dev' } }), {
    preview: { npmScript: 'dev' },
  })
  assert.deepEqual(toSchema({ features: { path: 'product/features' } }), {
    features: { path: 'product/features' },
  })
})
