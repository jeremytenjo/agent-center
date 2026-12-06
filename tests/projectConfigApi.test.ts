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
            preview: {
              envKeys: string[]
              script: string | null
              npmScript: string | null
            }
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
        assert.equal(body.config.preview.npmScript, 'web')
        assert.equal(body.config.preview.script, null)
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

test('accepts a full preview patch from the project configuration form', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-config-api-full-'))
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default { features: { path: 'features' } }\n`,
    )
    await withServer({
      root,
      run: async (base) => {
        const response = await fetch(`${base}/api/project/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            preview: {
              command: 'npm',
              args: ['run', 'web'],
              port: 3033,
              envFile: '.env.preview',
            },
            workspaces: { agentWorktrees: false },
          }),
        })
        assert.equal(response.status, 200)
        const read = await fetch(`${base}/api/project/config?refresh=1`)
        const body = (await read.json()) as {
          config: {
            preview: {
              command: string | null
              envFile: string | null
              port: number | null
            }
            workspaces: { agentWorktrees: boolean | null }
          }
        }
        assert.equal(body.config.preview.command, 'npm')
        assert.equal(body.config.preview.envFile, '.env.preview')
        assert.equal(body.config.preview.port, 3033)
        assert.equal(body.config.workspaces.agentWorktrees, false)
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('accepts a preview port save without an npm script field', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-config-api-port-'))
  try {
    await writeFile(
      join(root, 'agent-center.config.ts'),
      `export default {
  preview: {
    command: 'npm',
    args: ['run', 'dev:nextjs', '--', '-p', '{port}'],
  },
}
`,
    )
    await withServer({
      root,
      run: async (base) => {
        const response = await fetch(`${base}/api/project/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preview: { port: 3003 } }),
        })
        assert.equal(response.status, 200)
        const source = await readFile(join(root, 'agent-center.config.ts'), 'utf8')
        assert.match(source, /port: 3003/)
        assert.match(source, /command: ['"]npm['"]/)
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
      `import { defineAgentCenterConfig } from '@agent-center/schemas/define'\n\nexport default defineAgentCenterConfig({ preview: { npmScript: 'dev' } })\n`,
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
            join(root, 'node_modules', '@agent-center', 'schemas', 'package.json'),
            'utf8',
          ),
        ) as { name: string }
        assert.equal(manifest.name, '@agent-center/schemas')
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
