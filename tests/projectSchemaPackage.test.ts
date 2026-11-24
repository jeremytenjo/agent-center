import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

import { ensureProjectSchemaPackage } from '../src/core/repositories/projectSchemaPackage/projectSchemaPackage'
import { readProjectConfig } from '../src/core/repositories/projectConfig/projectConfig'

const schemasDirectory = fileURLToPath(new URL('../packages/schemas/', import.meta.url))

const createRoot = async (): Promise<string> =>
  mkdtemp(join(tmpdir(), 'agent-center-schema-package-'))

const importingConfig = `import { defineAgentCenterConfig } from '@feature-manager/schemas/define'

export default defineAgentCenterConfig({ preview: { npmScript: 'dev' } })
`

test('installs the app contract package when a config imports the helper', async () => {
  const root = await createRoot()
  try {
    const configFile = join(root, 'agent-center.config.ts')
    await writeFile(configFile, importingConfig)
    const result = await ensureProjectSchemaPackage({
      root,
      configFile,
      sourceDirectory: schemasDirectory,
    })
    assert.equal(result.schemaPackage.status, 'installed')
    assert.equal(result.schemaPackage.reason, null)
    const manifest = JSON.parse(
      await readFile(join(result.schemaPackage.target, 'package.json'), 'utf8'),
    )
    assert.equal(manifest.name, '@feature-manager/schemas')
    const stamp = JSON.parse(
      await readFile(join(result.schemaPackage.target, '.agent-center.json'), 'utf8'),
    )
    assert.equal(stamp.version, manifest.version)
    assert.match(stamp.hash, /^[a-f0-9]{64}$/)
    const config = await readProjectConfig({ root, refresh: true })
    assert.deepEqual(config.diagnostics, [])
    assert.equal(config.config.preview?.npmScript, 'dev')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the installed package resolves for TypeScript', async () => {
  const root = await createRoot()
  try {
    const configFile = join(root, 'agent-center.config.ts')
    await writeFile(configFile, importingConfig)
    await ensureProjectSchemaPackage({
      root,
      configFile,
      sourceDirectory: schemasDirectory,
    })
    const resolved = ts.resolveModuleName(
      '@feature-manager/schemas/define',
      configFile,
      {
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        module: ts.ModuleKind.ESNext,
      },
      ts.sys,
    )
    assert.ok(resolved.resolvedModule)
    assert.match(resolved.resolvedModule.resolvedFileName, /define\.d\.ts$/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('reuses a current install and refreshes a stale copy', async () => {
  const root = await createRoot()
  try {
    const configFile = join(root, 'agent-center.config.ts')
    await writeFile(configFile, importingConfig)
    const first = await ensureProjectSchemaPackage({
      root,
      configFile,
      sourceDirectory: schemasDirectory,
    })
    assert.equal(first.schemaPackage.status, 'installed')
    const second = await ensureProjectSchemaPackage({
      root,
      configFile,
      sourceDirectory: schemasDirectory,
    })
    assert.equal(second.schemaPackage.status, 'current')
    await writeFile(join(first.schemaPackage.target, 'define.js'), 'stale', 'utf8')
    const third = await ensureProjectSchemaPackage({
      root,
      configFile,
      sourceDirectory: schemasDirectory,
    })
    assert.equal(third.schemaPackage.status, 'installed')
    assert.match(
      await readFile(join(first.schemaPackage.target, 'define.js'), 'utf8'),
      /defineAgentCenterConfig/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('never overwrites a package installed from a registry', async () => {
  const root = await createRoot()
  try {
    const configFile = join(root, 'agent-center.config.ts')
    await writeFile(configFile, importingConfig)
    const target = join(root, 'node_modules', '@feature-manager', 'schemas')
    await mkdir(target, { recursive: true })
    await writeFile(
      join(target, 'package.json'),
      `${JSON.stringify({ name: '@feature-manager/schemas', version: '9.9.9' })}\n`,
      'utf8',
    )
    const result = await ensureProjectSchemaPackage({
      root,
      configFile,
      sourceDirectory: schemasDirectory,
    })
    assert.equal(result.schemaPackage.status, 'skipped')
    assert.equal(result.schemaPackage.reason, 'existing-package')
    assert.match(await readFile(join(target, 'package.json'), 'utf8'), /9\.9\.9/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('skips projects that do not reference the helper', async () => {
  const root = await createRoot()
  try {
    const configFile = join(root, 'agent-center.config.ts')
    await writeFile(configFile, `export default { preview: { npmScript: 'dev' } }\n`)
    const unreferenced = await ensureProjectSchemaPackage({
      root,
      configFile,
      sourceDirectory: schemasDirectory,
    })
    assert.equal(unreferenced.schemaPackage.status, 'skipped')
    assert.equal(unreferenced.schemaPackage.reason, 'not-referenced')
    const unconfigured = await ensureProjectSchemaPackage({
      root,
      configFile: null,
      sourceDirectory: schemasDirectory,
    })
    assert.equal(unconfigured.schemaPackage.reason, 'no-config')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('installs for projects that already have feature definitions', async () => {
  const root = await createRoot()
  try {
    const configFile = join(root, 'agent-center.config.ts')
    await writeFile(configFile, `export default { features: { path: 'features' } }\n`)
    await mkdir(join(root, 'features'), { recursive: true })
    const result = await ensureProjectSchemaPackage({
      root,
      configFile,
      featuresDirectory: join(root, 'features'),
      sourceDirectory: schemasDirectory,
    })
    assert.equal(result.schemaPackage.status, 'installed')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
