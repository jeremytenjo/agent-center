import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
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

test('main preview port settings read and update the workspace base url', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-preview-port-'))
  const root = join(directory, 'project')
  try {
    git(['init', '-b', 'main', root])
    await writeFile(join(root, 'shared.txt'), 'main content\n')
    commit(root, 'initial')
    await withServer({
      root,
      run: async (base) => {
        const initial = await getJson(`${base}/api/project/preview-port`)
        assert.equal(initial.status, 200)
        assert.equal(initial.body.port, 8099)
        assert.equal(initial.body.defaultPort, 8099)
        assert.equal(initial.body.customized, false)
        const moved = await postJson(`${base}/api/project/preview-port`, { port: 8101 })
        assert.equal(moved.status, 200)
        assert.equal(moved.body.url, 'http://127.0.0.1:8101')
        const workspaces = await getJson(`${base}/api/project/workspaces`)
        assert.equal(workspaces.body.baseUrl, 'http://127.0.0.1:8101')
        assert.match(
          await readFile(join(root, 'agent-center.config.ts'), 'utf8'),
          /port: 8101/,
        )
        const cleared = await postJson(`${base}/api/project/preview-port`, { port: 8099 })
        assert.equal(cleared.body.url, 'http://127.0.0.1:8099')
        const after = await getJson(`${base}/api/project/workspaces`)
        assert.equal(after.body.baseUrl, 'http://127.0.0.1:8099')
      },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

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
          'X-Ac-Workspace': linked.id,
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
          'X-Ac-Workspace': linked.id,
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

test('media previews respect workspace boundaries and support byte ranges', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-media-'))
  const root = join(directory, 'project')
  const worktree = join(directory, 'feature')
  try {
    git(['init', '-b', 'main', root])
    await writeFile(join(root, 'clip.mp4'), 'main-video')
    await writeFile(join(root, 'image.png'), Buffer.from([137, 80, 78, 71]))
    commit(root, 'initial')
    git(['-C', root, 'worktree', 'add', '-b', 'feature/media', worktree])
    await writeFile(join(worktree, 'clip.mp4'), 'feature-video')
    await symlink(join(directory, 'secret.png'), join(root, 'link.png'))
    await writeFile(join(directory, 'secret.png'), 'secret')
    await withServer({
      root,
      run: async (base) => {
        const listed = await getJson(`${base}/api/project/workspaces`)
        const linked = listed.body.workspaces.find((workspace: any) => !workspace.main)
        const image = await fetch(`${base}/api/project/media?path=image.png`)
        assert.equal(image.status, 200)
        assert.equal(image.headers.get('content-type'), 'image/png')
        assert.deepEqual(
          Buffer.from(await image.arrayBuffer()),
          Buffer.from([137, 80, 78, 71]),
        )
        const video = await fetch(
          `${base}/api/project/media?path=clip.mp4&workspace=${linked.id}`,
          { headers: { Range: 'bytes=0-6' } },
        )
        assert.equal(video.status, 206)
        assert.equal(video.headers.get('content-range'), 'bytes 0-6/13')
        assert.equal(await video.text(), 'feature')
        assert.equal(
          (
            await fetch(`${base}/api/project/media?path=clip.mp4`, {
              headers: { Range: 'bytes=100-' },
            })
          ).status,
          416,
        )
        assert.equal(
          (await fetch(`${base}/api/project/media?path=../secret.png`)).status,
          400,
        )
        assert.equal((await fetch(`${base}/api/project/media?path=link.png`)).status, 400)
        assert.equal(
          (await fetch(`${base}/api/project/media?path=secret.txt`)).status,
          404,
        )
        assert.equal(
          (await fetch(`${base}/api/project/media?path=file.constructor`)).status,
          404,
        )
      },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('removing a dirty workspace preserves its branch and refuses the main checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-remove-workspace-'))
  const root = join(directory, 'project')
  const worktree = join(directory, 'worktree')
  try {
    git(['init', '-b', 'main', root])
    await writeFile(join(root, 'file.txt'), 'original\n')
    commit(root, 'initial')
    git(['-C', root, 'worktree', 'add', '-b', 'feature/safe-removal', worktree])
    await withServer({
      root,
      run: async (base) => {
        const listed = await getJson(`${base}/api/project/workspaces`)
        const workspace = listed.body.workspaces.find((item: any) => !item.main)
        const main = await postJson(`${base}/api/project/workspaces/remove`, {
          workspaceId: 'main',
        })
        assert.equal(main.status, 409)
        await writeFile(join(worktree, 'file.txt'), 'uncommitted\n')
        const removed = await postJson(`${base}/api/project/workspaces/remove`, {
          workspaceId: workspace.id,
        })
        assert.equal(removed.status, 200)
        git([
          '-C',
          root,
          'show-ref',
          '--verify',
          '--quiet',
          'refs/heads/feature/safe-removal',
        ])
        const after = await getJson(`${base}/api/project/workspaces`)
        assert.equal(after.body.workspaces.length, 1)
      },
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
