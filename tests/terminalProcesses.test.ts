import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createServer } from 'vite'

import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import { terminalPlugin } from '../src/server/terminalPlugin/terminalPlugin'
import type { TerminalRuntime } from '../src/server/terminalPlugin/terminalRuntime'
import {
  createTerminalProcesses,
  TerminalProcessNotFoundError,
  type TerminalProcesses,
  type TerminalProcessSession,
} from '../src/server/terminalPlugin/terminalProcesses/terminalProcesses'
import {
  closeScreen,
  parseScreenList,
  parseTerminalScreenName,
  screenAvailable,
  screenExists,
  terminalScreenHash,
  terminalScreenName,
} from '../src/server/terminalPlugin/screenSessions/screenSessions'
import { terminalTerminatedMessage } from '../src/modules/workspace/core/terminalFailureMessage/terminalFailureMessage'
import type { TerminalProcess } from '../src/schemas/terminalProcess.schema'
import { createTempRepository } from './helpers/fixtures'

const screenName = (props: { hash: string; sessionId: string }): string =>
  `agent-center-v2-${props.hash}-${props.sessionId}`

const processView = (overrides: Partial<TerminalProcess> = {}): TerminalProcess => ({
  id: 'panel-1@main',
  workspaceId: 'main',
  workspaceName: 'Main',
  title: 'npm run dev',
  kind: 'script',
  status: 'running',
  pid: 4242,
  clients: 1,
  startedAt: '2026-01-01T12:00:00.000Z',
  terminatedAt: null,
  ...overrides,
})

test('screen listings map back to terminal sessions this project owns', () => {
  const { screens } = parseScreenList({
    output: [
      'There are screens on:',
      '\t72738.agent-center-v2-2b412f8060adde8e-test-1\t(Dead ???)',
      '\t60700.agent-center-v2-ab2f43aaced51606-preview-dev@main\t(Detached)',
      '\t1 Sockets in /tmp/.screen.',
    ].join('\n'),
  })
  assert.deepEqual(screens, [
    {
      pid: 72738,
      name: 'agent-center-v2-2b412f8060adde8e-test-1',
      state: 'Dead ???',
    },
    {
      pid: 60700,
      name: 'agent-center-v2-ab2f43aaced51606-preview-dev@main',
      state: 'Detached',
    },
  ])
  assert.deepEqual(
    parseTerminalScreenName({
      name: 'agent-center-v2-ab2f43aaced51606-preview-dev@main',
    }),
    { hash: 'ab2f43aaced51606', sessionId: 'preview-dev@main' },
  )
  assert.equal(parseTerminalScreenName({ name: 'agent-center-old-name' }), null)
  assert.equal(parseTerminalScreenName({ name: 'some-other-screen' }), null)
})

test('terminal process listing merges live sessions, detached screens, and endings', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'terminal-processes-')))
  try {
    const worktree = join(root, 'worktree')
    await mkdir(worktree)
    const mainHash = terminalScreenHash({ root }).hash
    const worktreeHash = terminalScreenHash({ root: worktree }).hash
    const sessions: TerminalProcessSession[] = [
      {
        id: 'panel-1@main',
        workspaceId: 'main',
        pid: 4242,
        clients: 1,
        startedAt: Date.now() - 60_000,
        script: 'dev',
        preview: false,
        title: null,
      },
    ]
    const closed: string[] = []
    const registry = createTerminalProcesses({
      root,
      listWorkspaces: async () => [
        { id: 'main', path: root, name: 'Main', branch: null },
        {
          id: 'worktree-1',
          path: worktree,
          name: 'Feature work',
          branch: 'feature',
        },
      ],
      listSessions: () => sessions,
      terminateSession: (params) => {
        const index = sessions.findIndex((session) => session.id === params.sessionId)
        if (index === -1) return null
        return sessions.splice(index, 1)[0] ?? null
      },
      closeScreen: (params) => {
        closed.push(params.name)
      },
      listScreens: () => ({
        screens: [
          {
            pid: 5151,
            name: screenName({
              hash: worktreeHash,
              sessionId: 'panel-2@worktree-1',
            }),
            state: 'Detached',
          },
          {
            pid: 6161,
            name: screenName({ hash: 'ffffffffffffffff', sessionId: 'other@main' }),
            state: 'Detached',
          },
          {
            pid: 7171,
            name: screenName({ hash: mainHash, sessionId: 'dead@main' }),
            state: 'Dead ???',
          },
        ],
      }),
      listProcesses: async () => [],
    })

    const listed = await registry.list()
    assert.deepEqual(listed.map((process) => process.id).sort(), [
      'panel-1@main',
      'panel-2@worktree-1',
    ])
    const live = listed.find((process) => process.id === 'panel-1@main')
    assert.equal(live?.status, 'running')
    assert.equal(live?.title, 'npm run dev')
    assert.equal(live?.kind, 'script')
    const detached = listed.find((process) => process.id === 'panel-2@worktree-1')
    assert.equal(detached?.status, 'detached')
    assert.equal(detached?.workspaceName, 'Feature work')
    assert.equal(detached?.pid, 5151)

    const ended = await registry.terminate({ sessionId: 'panel-1@main' })
    assert.equal(ended.process.status, 'terminated')
    assert.equal(ended.process.clients, 0)
    assert.ok(ended.process.terminatedAt)
    assert.equal(registry.terminated({ sessionId: 'panel-1@main' })?.status, 'terminated')
    const after = await registry.list()
    assert.equal(after.filter((process) => process.id === 'panel-1@main').length, 1)
    assert.equal(
      after.find((process) => process.id === 'panel-1@main')?.status,
      'terminated',
    )

    const endedScreen = await registry.terminate({ sessionId: 'panel-2@worktree-1' })
    assert.equal(endedScreen.process.terminatedAt !== null, true)
    assert.deepEqual(closed, [
      screenName({ hash: worktreeHash, sessionId: 'panel-2@worktree-1' }),
    ])

    await assert.rejects(
      () => registry.terminate({ sessionId: 'missing@main' }),
      TerminalProcessNotFoundError,
    )

    registry.forget({ sessionId: 'panel-1@main' })
    assert.equal(registry.terminated({ sessionId: 'panel-1@main' }), null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a terminated row stops applying after its retention window', async () => {
  let clock = 1_000
  const session: TerminalProcessSession = {
    id: 'panel-1@main',
    workspaceId: 'main',
    pid: 4242,
    clients: 0,
    startedAt: clock,
    script: null,
    preview: false,
    title: null,
  }
  const sessions = [session]
  const registry = createTerminalProcesses({
    root: '/tmp',
    listWorkspaces: async () => [
      { id: 'main', path: '/tmp', name: 'Main', branch: null },
    ],
    listSessions: () => sessions,
    terminateSession: () => {
      sessions.splice(0, sessions.length)
      return session
    },
    listScreens: () => ({ screens: [] }),
    listProcesses: async () => [],
    now: () => clock,
  })
  await registry.terminate({ sessionId: 'panel-1@main' })
  assert.equal(registry.terminated({ sessionId: 'panel-1@main' })?.status, 'terminated')
  clock += 31 * 60 * 1000
  assert.equal(registry.terminated({ sessionId: 'panel-1@main' }), null)
  assert.equal((await registry.list()).length, 0)
})

test(
  'detached project terminals are listed and terminated through the API',
  { skip: !screenAvailable().available },
  async () => {
    const fixture = await createTempRepository()
    const root = await realpath(fixture.root)
    const sessionId = `probe-${randomUUID()}@main`
    const name = terminalScreenName({ root, id: sessionId }).name
    spawnSync('/usr/bin/screen', ['-dmS', name, '/bin/sh', '-c', 'sleep 120'])
    const runtime: TerminalRuntime = {}
    const server = await createServer({
      configFile: false,
      root: fixture.root,
      plugins: [
        agentCenterApiPlugin({ root: fixture.root, terminalLifecycle: runtime }),
        terminalPlugin({ root: fixture.root, lifecycle: runtime }),
      ],
      server: { host: '127.0.0.1', port: 0 },
    })
    try {
      await server.listen()
      const address = server.httpServer?.address()
      assert.ok(address && typeof address !== 'string')
      const base = `http://127.0.0.1:${address.port}`
      let listed: TerminalProcess | undefined
      const deadline = Date.now() + 8000
      while (Date.now() < deadline) {
        const response = await getJson(`${base}/api/terminal/processes`)
        const processes = response.body.processes as TerminalProcess[]
        listed = processes.find((process) => process.id === sessionId)
        if (listed) break
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      assert.ok(listed, 'The detached screen session is listed.')
      assert.equal(listed.workspaceId, 'main')
      assert.equal(listed.status, 'detached')

      const ended = await postJson(`${base}/api/terminal/processes/terminate`, {
        sessionId,
      })
      assert.equal(ended.status, 200)
      assert.equal((ended.body.process as TerminalProcess).status, 'terminated')
      const after = await getJson(`${base}/api/terminal/processes`)
      const endedRow = (after.body.processes as TerminalProcess[]).find(
        (process) => process.id === sessionId,
      )
      assert.equal(endedRow?.status, 'terminated')
      const goneBy = Date.now() + 10_000
      while (Date.now() < goneBy && screenExists({ name }).exists) {
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
      assert.equal(screenExists({ name }).exists, false)
    } finally {
      closeScreen({ name })
      await server.close()
      await fixture.cleanup()
    }
  },
)

test('a terminated terminal tab says where the process was ended', () => {
  assert.equal(terminalTerminatedMessage({}), 'Terminated from the Debug page.')
  assert.match(
    terminalTerminatedMessage({ at: '2026-01-01T12:00:00.000Z' }),
    /^Terminated from the Debug page at /,
  )
})

const withApiServer = async (props: {
  root: string
  registry?: TerminalProcesses
  run: (base: string) => Promise<void>
}): Promise<void> => {
  const server = await createServer({
    configFile: false,
    root: props.root,
    plugins: [
      agentCenterApiPlugin({
        root: props.root,
        ...(props.registry ? { terminalLifecycle: { processes: props.registry } } : {}),
      }),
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

const getJson = async (
  url: string,
): Promise<{ status: number; body: { [key: string]: unknown } }> => {
  const response = await fetch(url)
  return { status: response.status, body: await response.json() }
}

const postJson = async (
  url: string,
  body: unknown,
): Promise<{ status: number; body: { [key: string]: unknown } }> => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

test('terminal process endpoints list and terminate sessions', async () => {
  const fixture = await createTempRepository()
  const ended = new Map<string, TerminalProcess>()
  const registry: TerminalProcesses = {
    available: true,
    list: async () => [processView(), ...ended.values()],
    terminate: async (params) => {
      if (params.sessionId !== 'panel-1@main') throw new TerminalProcessNotFoundError()
      const process = processView({
        status: 'terminated',
        clients: 0,
        terminatedAt: '2026-01-01T12:05:00.000Z',
      })
      ended.set(process.id, process)
      return { process }
    },
    terminated: (params) => ended.get(params.sessionId) ?? null,
    forget: (params) => {
      ended.delete(params.sessionId)
    },
  }
  try {
    await withApiServer({
      root: fixture.root,
      registry,
      run: async (base) => {
        const listed = await getJson(`${base}/api/terminal/processes`)
        assert.equal(listed.status, 200)
        assert.equal(listed.body.available, true)
        assert.deepEqual(listed.body.project, {
          name: basename(fixture.root),
          root: fixture.root,
        })
        const processes = listed.body.processes as TerminalProcess[]
        assert.equal(processes.length, 1)
        assert.equal(processes[0]?.id, 'panel-1@main')

        const terminated = await postJson(`${base}/api/terminal/processes/terminate`, {
          sessionId: 'panel-1@main',
        })
        assert.equal(terminated.status, 200)
        assert.equal((terminated.body.process as TerminalProcess).status, 'terminated')

        const missing = await postJson(`${base}/api/terminal/processes/terminate`, {
          sessionId: 'missing@main',
        })
        assert.equal(missing.status, 404)

        const invalid = await postJson(`${base}/api/terminal/processes/terminate`, {})
        assert.equal(invalid.status, 400)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('the terminal process endpoint reports an unavailable terminal host', async () => {
  const fixture = await createTempRepository()
  try {
    await withApiServer({
      root: fixture.root,
      run: async (base) => {
        const listed = await getJson(`${base}/api/terminal/processes`)
        assert.equal(listed.status, 200)
        assert.equal(listed.body.available, false)
        assert.deepEqual(listed.body.processes, [])
      },
    })
  } finally {
    await fixture.cleanup()
  }
})
