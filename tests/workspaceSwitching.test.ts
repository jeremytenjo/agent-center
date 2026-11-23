import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'

import { agentCenterApiPlugin } from '../src/server/agentCenterApi'

const git = (args: string[]): void => {
  execFileSync('git', args, { stdio: 'ignore' })
}

const commit = (root: string, message: string): void => {
  git(['-C', root, 'add', '-A'])
  git([
    '-C',
    root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-qm',
    message,
  ])
}

type ApiResult = { status: number; body: any }

const getJson = async (url: string, headers: Record<string, string> = {}) => {
  const response = await fetch(url, { headers })
  return { status: response.status, body: (await response.json()) as any }
}

const postJson = async (url: string, body: unknown): Promise<ApiResult> => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: (await response.json()) as any }
}

const withServer = async (props: {
  root: string
  run: (base: string) => Promise<void>
}): Promise<void> => {
  const server = await createServer({
    configFile: false,
    root: props.root,
    plugins: [
      agentCenterApiPlugin({ root: props.root, mainAppUrl: 'http://127.0.0.1:8099' }),
    ],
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

test('project panels read the selected worktree and keep Main on the checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-switch-'))
  const root = join(directory, 'project')
  const worktree = join(directory, 'example')
  try {
    git(['init', '-b', 'main', root])
    await writeFile(join(root, 'shared.txt'), 'main content\n')
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ scripts: { dev: 'node dev.js' } }),
    )
    commit(root, 'initial')
    git(['-C', root, 'worktree', 'add', '-b', 'feature/example', worktree])
    await writeFile(join(worktree, 'shared.txt'), 'worktree content\n')
    await writeFile(
      join(worktree, 'package.json'),
      JSON.stringify({ scripts: { dev: 'vite --host 127.0.0.1' } }),
    )

    await withServer({
      root,
      run: async (base) => {
        const listed = await getJson(`${base}/api/project/workspaces`)
        assert.equal(listed.status, 200)
        assert.equal(listed.body.baseUrl, 'http://127.0.0.1:8099')
        const main = listed.body.workspaces.find((workspace: any) => workspace.main)
        const linked = listed.body.workspaces.find((workspace: any) => !workspace.main)
        assert.equal(main.id, 'main')
        assert.equal(main.dev, null)
        assert.match(linked.id, /^worktree-[0-9a-f]{12}$/)
        assert.equal(linked.branch, 'feature/example')

        const checkout = await getJson(`${base}/api/project/file?path=shared.txt`)
        assert.equal(checkout.body.text, 'main content\n')

        const fromHeader = await getJson(`${base}/api/project/file?path=shared.txt`, {
          'X-Fm-Workspace': linked.id,
        })
        assert.equal(fromHeader.status, 200)
        assert.equal(fromHeader.body.text, 'worktree content\n')

        const fromQuery = await getJson(
          `${base}/api/project/file?path=shared.txt&workspace=${linked.id}`,
        )
        assert.equal(fromQuery.body.text, 'worktree content\n')

        const mainStatus = await getJson(`${base}/api/source-control/status`)
        const featureStatus = await getJson(
          `${base}/api/source-control/status?workspace=${linked.id}`,
        )
        assert.equal(mainStatus.body.branch, 'main')
        assert.equal(featureStatus.body.branch, 'feature/example')

        const npmScripts = await getJson(`${base}/api/project/npm-scripts`, {
          'X-Fm-Workspace': linked.id,
        })
        assert.deepEqual(npmScripts.body.scripts, [
          { name: 'dev', command: 'vite --host 127.0.0.1' },
        ])

        const unknown = await getJson(
          `${base}/api/project/files?workspace=worktree-000000000000`,
        )
        assert.equal(unknown.status, 400)
        assert.match(unknown.body.error.message, /no longer available/)

        const mainServer = await postJson(`${base}/api/workspaces/dev-servers`, {
          workspaceId: 'main',
          action: 'start',
        })
        assert.equal(mainServer.status, 400)
        assert.match(mainServer.body.error.message, /own development server/)

        const devServers = await getJson(`${base}/api/workspaces/dev-servers`)
        assert.equal(devServers.status, 200)
        assert.deepEqual(devServers.body.servers, [])
        assert.equal(devServers.body.baseUrl, 'http://127.0.0.1:8099')
      },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('the workspace boundary rejects a path outside the checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-switch-'))
  const root = join(directory, 'project')
  try {
    git(['init', '-b', 'main', root])
    await writeFile(join(root, 'shared.txt'), 'main content\n')
    commit(root, 'initial')
    await withServer({
      root,
      run: async (base) => {
        const traversal = await getJson(`${base}/api/project/file?path=../secret.txt`)
        assert.equal(traversal.status, 400)
        assert.match(traversal.body.error.message, /Invalid project path/)
      },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
