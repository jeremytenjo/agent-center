import assert from 'node:assert/strict'
import test from 'node:test'

import { deriveProjectSetupIssues } from '../src/lib/projectSetup/projectSetup'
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
    features: { path: 'features', fullPath: '/repo/features', exists: false },
    workspaces: { agentWorktrees: null },
    project: { logoPath: null },
  },
  source: 'default',
  file: null,
  configFile: null,
  diagnostics: [],
  warnings: [],
}

test('reports every setup issue for an unconfigured project', () => {
  const issues = deriveProjectSetupIssues({
    config: base,
    isRepo: false,
    scripts: [],
  })
  assert.deepEqual(
    issues.map((issue) => issue.id),
    ['git', 'config', 'dev'],
  )
})

test('asks for a dev script only when the project has a package.json', () => {
  const configured: ProjectConfigView = {
    ...base,
    source: 'config',
    config: {
      ...base.config,
      features: { path: 'features', fullPath: '/repo/features', exists: true },
    },
  }
  const ids = (hasPackageJson: boolean) =>
    deriveProjectSetupIssues({
      config: configured,
      isRepo: true,
      scripts: [],
      hasPackageJson,
    }).map((issue) => issue.id)
  assert.deepEqual(ids(true), ['dev'])
  assert.deepEqual(ids(false), [])
})

test('reports nothing for a configured project', () => {
  const issues = deriveProjectSetupIssues({
    config: {
      ...base,
      source: 'config',
      config: {
        ...base.config,
        features: { path: 'features', fullPath: '/repo/features', exists: true },
      },
    },
    isRepo: true,
    scripts: [{ name: 'dev' }],
  })
  assert.deepEqual(issues, [])
})

test('reports config diagnostics and accepts a configured preview command', () => {
  const issues = deriveProjectSetupIssues({
    config: {
      ...base,
      source: 'config',
      diagnostics: [
        { code: 'AC105', message: 'Unexpected token', file: 'agent-center.config.ts' },
      ],
      config: {
        ...base.config,
        features: { path: 'features', fullPath: '/repo/features', exists: true },
        preview: { ...base.config.preview, command: 'npm run preview' },
      },
    },
    isRepo: true,
    scripts: [],
  })
  assert.deepEqual(
    issues.map((issue) => issue.id),
    ['config'],
  )
  assert.match(issues[0]?.detail ?? '', /Unexpected token/)
})

test('accepts an explicitly configured npm script and reports a missing one', () => {
  const config: ProjectConfigView = {
    ...base,
    source: 'config',
    config: {
      ...base.config,
      preview: { ...base.config.preview, npmScript: 'start-web' },
    },
  }
  assert.deepEqual(
    deriveProjectSetupIssues({ config, isRepo: true, scripts: [{ name: 'start-web' }] }),
    [],
  )
  assert.deepEqual(
    deriveProjectSetupIssues({ config, isRepo: true, scripts: [{ name: 'dev' }] }).map(
      (issue) => issue.id,
    ),
    ['dev'],
  )
})

test('accepts the web script fallback for previews', () => {
  const issues = deriveProjectSetupIssues({
    config: {
      ...base,
      source: 'config',
      config: {
        ...base.config,
        features: { path: 'features', fullPath: '/repo/features', exists: true },
      },
    },
    isRepo: true,
    scripts: [{ name: 'web' }],
  })
  assert.deepEqual(issues, [])
})
