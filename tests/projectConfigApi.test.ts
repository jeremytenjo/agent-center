import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'

import { agentCenterApiPlugin } from '../src/server/agentCenterApi'

const withServer = async (props: {
  root: string
  run: (base: string) => Promise<void>
}): Promise<void> => {
  const server = await createServer({
    configFile: false,
    root: props.root,
    plugins: [agentCenterApiPlugin({ root: props.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string')
    throw new Error('The API server did not bind a port.')
  try {
    await props.run(`http://127.0.0.1:${address.port}`)
  } finally {
    await server.close()
  }
}

test('serves the project config without exposing environment values', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-config-api-'))
  try {
    await mkdir(join(root, 'integrations', 'agent-center'), { recursive: true })
    await mkdir(join(root, 'product', 'features'), { recursive: true })
    const realRoot = await realpath(root)
    await writeFile(
      join(root, 'integrations', 'agent-center', 'agent-center.config.ts'),
      `export default {\n  preview: {\n    script: 'web',\n    envFile: '.env.local',\n    env: { SECRET: 'do-not-leak' },\n  },\n  features: { path: 'product/features' },\n  workspaces: { agentWorktrees: true },\n}\n`,
    )
    await withServer({
      root,
      run: async (base) => {
        const response = await fetch(`${base}/api/project/config`)
        assert.equal(response.status, 200)
        const body = (await response.json()) as {
          source: string
          file: string | null
          configFile: string | null
          config: {
            preview: { envKeys: string[]; script: string | null }
            features: { path: string; fullPath: string; exists: boolean }
            workspaces: { agentWorktrees: boolean | null }
          }
          diagnostics: unknown[]
        }
        assert.equal(body.source, 'config')
        assert.equal(body.file, 'integrations/agent-center/agent-center.config.ts')
        assert.equal(
          body.configFile,
          join(realRoot, 'integrations/agent-center/agent-center.config.ts'),
        )
        assert.equal(body.config.features.path, 'product/features')
        assert.equal(body.config.features.fullPath, join(realRoot, 'product/features'))
        assert.equal(body.config.features.exists, true)
        assert.equal(body.config.preview.script, 'web')
        assert.deepEqual(body.config.preview.envKeys, ['SECRET'])
        assert.equal(body.config.workspaces.agentWorktrees, true)
        assert.deepEqual(body.diagnostics, [])
        assert.equal(JSON.stringify(body).includes('do-not-leak'), false)

        const refreshed = await fetch(`${base}/api/project/config?refresh=1`)
        assert.equal(refreshed.status, 200)
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('reports multiple config files instead of choosing one', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-config-api-multi-'))
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await mkdir(join(root, 'integrations', 'agent-center'), { recursive: true })
    await writeFile(
      join(root, 'integrations', 'agent-center', 'agent-center.config.ts'),
      `export default { features: { path: 'product/features' } }\n`,
    )
    await withServer({
      root,
      run: async (base) => {
        const response = await fetch(`${base}/api/project/config`)
        const body = (await response.json()) as {
          source: string
          diagnostics: { message: string }[]
        }
        assert.equal(body.source, 'default')
        assert.match(body.diagnostics[0]!.message, /more than one/)
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('installs the authoring contract when the config imports it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-config-api-contract-'))
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `import { defineAgentCenterConfig } from '@feature-manager/schemas/define'\n\nexport default defineAgentCenterConfig({ preview: { npmScript: 'dev' } })\n`,
    )
    await withServer({
      root,
      run: async (base) => {
        const response = await fetch(`${base}/api/project/config?refresh=1`)
        assert.equal(response.status, 200)
        const body = (await response.json()) as {
          source: string
          diagnostics: unknown[]
        }
        assert.equal(body.source, 'config')
        assert.deepEqual(body.diagnostics, [])
        const manifest = JSON.parse(
          await readFile(
            join(root, 'node_modules', '@feature-manager', 'schemas', 'package.json'),
            'utf8',
          ),
        ) as { name: string }
        assert.equal(manifest.name, '@feature-manager/schemas')
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
