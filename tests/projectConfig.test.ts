import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  clearProjectConfigCache,
  findProjectConfigFiles,
  readProjectConfig,
  toProjectConfigView,
  updateProjectConfig,
} from '../src/core/repositories/projectConfig/projectConfig'
import { resolveFeaturesRoot } from '../src/core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

const createRoot = async (): Promise<string> =>
  mkdtemp(join(tmpdir(), 'agent-center-project-config-'))

test('finds a config at the root or inside a vendored integration', async () => {
  const root = await createRoot()
  try {
    await mkdir(join(root, 'integrations', 'agent-center'), { recursive: true })
    await writeFile(
      join(root, 'integrations', 'agent-center', 'agent-center.config.ts'),
      `export default {\n  features: { path: 'product/features' },\n  preview: { script: 'web' },\n}\n`,
    )
    const found = await findProjectConfigFiles({ root })
    assert.deepEqual(
      found.files.map((file) => file.relativePath),
      ['integrations/agent-center/agent-center.config.ts'],
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.source, 'config')
    assert.equal(result.file, 'integrations/agent-center/agent-center.config.ts')
    assert.equal(result.diagnostics.length, 0)
    assert.equal(result.config.features?.path, 'product/features')
    const resolved = await resolveFeaturesRoot({ root, refresh: true })
    assert.equal(resolved.featuresPath, 'product/features')
    assert.equal(resolved.featuresRoot, join(await realpath(root), 'product', 'features'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('updates preview and features while preserving advanced preview fields', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `import { defineAgentCenterConfig } from '@feature-manager/schemas/define'
export default defineAgentCenterConfig({
  preview: { script: 'web', envFile: '.env.local', env: { APP_MODE: 'development' } },
  features: { path: 'features' },
  workspaces: { agentWorktrees: true },
})
`,
    )
    await updateProjectConfig({
      root,
      patch: { preview: { npmScript: 'dev' }, features: { path: 'docs/features' } },
    })
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.diagnostics.length, 0)
    assert.equal(result.config.preview?.npmScript, 'dev')
    assert.equal(result.config.preview?.script, undefined)
    assert.equal(result.config.preview?.envFile, '.env.local')
    assert.deepEqual(result.config.preview?.env, { APP_MODE: 'development' })
    assert.equal(result.config.features?.path, 'docs/features')
    assert.equal(result.config.workspaces?.agentWorktrees, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects config form saves while the config file has errors', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { preview: { command: 'npm' } }\n`,
    )
    await assert.rejects(
      updateProjectConfig({
        root,
        patch: { features: { path: 'features' } },
      }),
      /Fix the agent-center.config.ts errors/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('does not search generated folders or follow symlinked directories', async () => {
  const root = await createRoot()
  const outside = await createRoot()
  try {
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
    await writeFile(
      join(root, 'node_modules', 'pkg', 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await writeFile(
      join(outside, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await symlink(outside, join(root, 'linked'))
    const found = await findProjectConfigFiles({ root })
    assert.deepEqual(found.files, [])
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('rejects multiple config files and applies none', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await mkdir(join(root, 'integrations', 'agent-center'), { recursive: true })
    await writeFile(
      join(root, 'integrations', 'agent-center', 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.source, 'default')
    assert.match(result.diagnostics[0]!.message, /more than one/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('loads declarative config data and rejects executable expressions', async () => {
  const root = await createRoot()
  try {
    const path = join(root, 'agent-center.config.ts')
    await writeFile(
      path,
      `import { defineAgentCenterConfig } from '@feature-manager/schemas/define'
const featuresPath = 'docs/features'
export default defineAgentCenterConfig({
  preview: { script: 'web', envFile: '.env.local', env: { APP_MODE: 'development' } },
  features: { path: featuresPath },
  workspaces: { agentWorktrees: true },
})
`,
    )
    const valid = await readProjectConfig({ root, refresh: true })
    assert.equal(valid.diagnostics.length, 0)
    assert.equal(valid.config.features?.path, 'docs/features')
    assert.equal(valid.config.workspaces?.agentWorktrees, true)
    await writeFile(path, `export default { preview: { script: process.env.SCRIPT } }\n`)
    const invalid = await readProjectConfig({ root, refresh: true })
    assert.equal(invalid.source, 'config')
    assert.ok(invalid.diagnostics.some((diagnostic) => diagnostic.code === 'FM100'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects invalid schemas and missing default exports', async () => {
  const root = await createRoot()
  try {
    const path = join(root, 'agent-center.config.ts')
    await writeFile(path, `export default { preview: { command: 'npm' } }\n`)
    const command = await readProjectConfig({ root, refresh: true })
    assert.ok(command.diagnostics.some((diagnostic) => diagnostic.code === 'FM105'))
    await writeFile(path, `export const value = 1\n`)
    const missing = await readProjectConfig({ root, refresh: true })
    assert.ok(missing.diagnostics.some((diagnostic) => diagnostic.code === 'FM103'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('ignores legacy JSON config files and warns about them', async () => {
  const root = await createRoot()
  try {
    await writeFile(join(root, '.agent-center.json'), '{"preview":{"script":"dev"}}')
    await writeFile(join(root, '.agent-center.local.json'), '{"preview":{}}')
    await mkdir(join(root, '.feature-manager'), { recursive: true })
    await writeFile(
      join(root, '.feature-manager', 'workspace-settings.json'),
      '{"agentWorktrees":true}',
    )
    const result = await readProjectConfig({ root, refresh: true })
    assert.equal(result.source, 'default')
    assert.equal(result.config.preview, undefined)
    assert.ok(result.warnings.some((warning) => warning.includes('.agent-center.json')))
    assert.ok(
      result.warnings.some((warning) => warning.includes('workspace-settings.json')),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('redacts inline environment values from the API view', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default {\n  preview: { env: { SECRET_VALUE: 'do-not-leak' } },\n}\n`,
    )
    const result = await readProjectConfig({ root, refresh: true })
    const view = toProjectConfigView({
      root,
      result,
      featuresPath: 'features',
      featuresExists: false,
    })
    assert.deepEqual(view.config.preview.envKeys, ['SECRET_VALUE'])
    assert.equal(view.configFile, join(root, 'agent-center.config.ts'))
    assert.equal(view.config.features.fullPath, join(root, 'features'))
    assert.equal(JSON.stringify(view).includes('do-not-leak'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('validates the features path and keeps it inside the project', async () => {
  const root = await createRoot()
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: '../outside' } }\n`,
    )
    await assert.rejects(
      () => resolveFeaturesRoot({ root, refresh: true }),
      /relative folder|inside the project/,
    )
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: '.git/features' } }\n`,
    )
    await assert.rejects(
      () => resolveFeaturesRoot({ root, refresh: true }),
      /Do not store features under/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('refresh clears a cached empty discovery', async () => {
  const root = await createRoot()
  try {
    assert.equal((await readProjectConfig({ root })).source, 'default')
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    clearProjectConfigCache({ root })
    assert.equal((await readProjectConfig({ root })).source, 'config')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('ignores unrelated asset files when applying the discovery budget', async () => {
  const root = await createRoot()
  try {
    await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        writeFile(join(root, `asset-${index}.jpg`), ''),
      ),
    )
    await mkdir(join(root, 'integration'))
    await writeFile(
      join(root, 'integration', 'agent-center.config.ts'),
      `export default { preview: { npmScript: 'dev' } }`,
    )
    const found = await findProjectConfigFiles({ root, maxEntries: 2 })
    assert.deepEqual(found.diagnostics, [])
    assert.deepEqual(
      found.files.map((file) => file.relativePath),
      ['integration/agent-center.config.ts'],
    )
    const config = await readProjectConfig({ root })
    assert.equal(config.config.preview?.npmScript, 'dev')
    assert.equal(
      toProjectConfigView({
        root,
        result: config,
        featuresPath: 'features',
        featuresExists: false,
      }).config.preview.npmScript,
      'dev',
    )
    await mkdir(join(root, 'another'))
    const bounded = await findProjectConfigFiles({ root, maxEntries: 1 })
    assert.match(bounded.diagnostics[0]?.message ?? '', /Stopped looking/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('accepts npmScript and rejects conflicting preview command options', async () => {
  const root = await createRoot()
  try {
    const path = join(root, 'agent-center.config.ts')
    await writeFile(path, `export default { preview: { npmScript: 'dev' } }`)
    assert.deepEqual((await readProjectConfig({ root, refresh: true })).diagnostics, [])
    for (const extra of ["script: 'web'", "command: 'npm', args: ['run', 'dev']"]) {
      await writeFile(path, `export default { preview: { npmScript: 'dev', ${extra} } }`)
      assert.match(
        (await readProjectConfig({ root, refresh: true })).diagnostics[0]?.message ?? '',
        /Set only one/,
      )
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
