import { DEFAULT_AUTONOMY } from '../src/schemas/autonomy.schema'
import assert from 'node:assert/strict'
import test from 'node:test'

import { deriveProjectSetupIssues } from '../src/modules/projectSetup/lib/projectSetup/projectSetup'
import type { ProjectConfigView } from '../src/schemas/projectConfig.schema'

const base: ProjectConfigView = {
  config: {
    preview: {
      command: null,
      args: null,
      script: null,
      npmScript: null,
      port: null,
      defaultPort: 8081,
      envFile: null,
      envKeys: [],
    },
    features: {
      path: 'features',
      fullPath: '/repo/features',
      exists: false,
      autonomy: DEFAULT_AUTONOMY,
    },
    workspaces: { agentWorktrees: null },
    project: { logoPath: null },
  },
  source: 'default',
  file: null,
  configFile: null,
  diagnostics: [],
  warnings: [],
}

test('reports Git and configuration issues for an unconfigured project', () => {
  const issues = deriveProjectSetupIssues({ config: base, isRepo: false })
  assert.deepEqual(
    issues.map((issue) => issue.id),
    ['git', 'config-missing'],
  )
})

test('reports no setup issues for a Git project configured without a preview command', () => {
  const config: ProjectConfigView = { ...base, source: 'config' }
  assert.deepEqual(deriveProjectSetupIssues({ config, isRepo: true }), [])
})

test('reports config diagnostics', () => {
  const issues = deriveProjectSetupIssues({
    config: {
      ...base,
      source: 'config',
      diagnostics: [
        { code: 'AC105', message: 'Unexpected token', file: 'agent-center.config.ts' },
      ],
    },
    isRepo: true,
  })
  assert.deepEqual(
    issues.map((issue) => issue.id),
    ['config-invalid'],
  )
  assert.match(issues[0]?.detail ?? '', /Unexpected token/)
})
