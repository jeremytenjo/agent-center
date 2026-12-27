import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import test from 'node:test'

import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import { createAgentType } from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import {
  createConversationRuntimeSupervisor,
  createRuntimeSupervisor,
  restartRuntimeSupervisor,
  runtimeStamp,
} from '../src/server/agents/runtimeRecovery/supervisor'
import { createTempRepository } from './helpers/fixtures'
import {
  fakeCodex,
  fakeDsh,
  stopSupervisor,
  waitFor,
  waitForExit,
} from './helpers/agentRuntimeRecovery'

test('a lost supervisor does not replay or start a second owner for an uncertain run', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-long-dsh')
  const launches = join(fixture.root, 'launches.txt')
  await writeFile(
    executable,
    `#!/usr/bin/env node
const fs = require('node:fs')
process.stdin.resume()
process.stdin.on('end', () => {
 fs.appendFileSync(${JSON.stringify(launches)}, 'launch\\n')
 console.log(JSON.stringify({type:'session',sessionId:'long-session'}))
 setTimeout(() => console.log(JSON.stringify({type:'final',reason:{kind:'completed'},text:'late'})), 15000)
})
`,
  )
  await chmod(executable, 0o755)
  const priorKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
  const options = { root: fixture.root, dshCommand: executable }
  let oldPid = 0
  try {
    const first = createRuntimeSupervisor(options)
    await first.sendFeature({
      featureId: fixture.featureId,
      message: 'Do work',
      model: 'deepseek-flash',
    })
    await waitFor({
      check: async () => Boolean(await readFile(launches, 'utf8').catch(() => '')),
    })
    const hash = createHash('sha256').update(fixture.root).digest('hex').slice(0, 24)
    const ownerPath = join(
      tmpdir(),
      `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`,
      'owner.json',
    )
    oldPid = JSON.parse(await readFile(ownerPath, 'utf8')).pid as number
    process.kill(oldPid, 'SIGKILL')
    await waitForExit(oldPid)
    const next = createRuntimeSupervisor(options)
    const observed = await next.inspectFeature({ featureId: fixture.featureId })
    assert.match(observed.runtimeError ?? '', /may still be running|interrupted/)
    await assert.rejects(
      next.sendFeature({ featureId: fixture.featureId, message: 'repeat' }),
      /earlier supervisor may still own|interrupted|still responding/,
    )
    assert.equal((await readFile(launches, 'utf8')).trim().split('\n').length, 1)
  } finally {
    if (oldPid > 1) {
      try {
        process.kill(-oldPid, 'SIGKILL')
      } catch {
        /* Already stopped. */
      }
    }
    await stopSupervisor({ root: fixture.root })
    if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = priorKey
    await fixture.cleanup()
  }
})

for (const provider of ['dsh', 'codex'] as const) {
  test(`${provider} development API server restart reattaches to the active supervisor`, async () => {
    const { createServer } = await import('vite')
    const { agentCenterApiPlugin } = await import('../src/server/agentCenterApi')
    const fixture = await createTempRepository()
    const executable = join(fixture.root, `fake-api-${provider}`)
    await writeFile(executable, provider === 'dsh' ? fakeDsh : fakeCodex)
    await chmod(executable, 0o755)
    const priorKey = process.env.DEEPSEEK_API_KEY
    const priorCommand =
      provider === 'dsh' ? process.env.AC_DSH_COMMAND : process.env.AC_CODEX_COMMAND
    process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
    if (provider === 'dsh') process.env.AC_DSH_COMMAND = executable
    else process.env.AC_CODEX_COMMAND = executable
    const newServer = () =>
      createServer({
        configFile: false,
        root: fixture.root,
        plugins: [agentCenterApiPlugin({ root: fixture.root })],
        server: { host: '127.0.0.1', port: 0 },
      })
    let server = await newServer()
    try {
      await server.listen()
      let address = server.httpServer!.address()
      assert.ok(address && typeof address !== 'string')
      let base = `http://127.0.0.1:${address.port}`
      const sent = await fetch(
        `${base}/api/features/${fixture.featureId}/agent/messages`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: 'hello',
            ...(provider === 'dsh' ? { model: 'deepseek-flash' } : {}),
          }),
        },
      )
      assert.equal(sent.status, 200)
      await server.close()
      server = await newServer()
      await server.listen()
      address = server.httpServer!.address()
      assert.ok(address && typeof address !== 'string')
      base = `http://127.0.0.1:${address.port}`
      const active = (await (
        await fetch(`${base}/api/features/${fixture.featureId}/agent`)
      ).json()) as { busy: boolean }
      assert.equal(active.busy, true)
      await waitFor({
        check: async () => {
          const result = (await (
            await fetch(`${base}/api/features/${fixture.featureId}/agent`)
          ).json()) as { busy: boolean; history: unknown }
          return (
            !result.busy &&
            JSON.stringify(result.history).includes(
              provider === 'dsh' ? 'DeepSeek recovered reply' : 'Codex recovered reply',
            )
          )
        },
      })
    } finally {
      await server.close()
      await stopSupervisor({ root: fixture.root })
      if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
      else process.env.DEEPSEEK_API_KEY = priorKey
      if (provider === 'dsh') {
        if (priorCommand === undefined) delete process.env.AC_DSH_COMMAND
        else process.env.AC_DSH_COMMAND = priorCommand
      } else {
        if (priorCommand === undefined) delete process.env.AC_CODEX_COMMAND
        else process.env.AC_CODEX_COMMAND = priorCommand
      }
      await fixture.cleanup()
    }
  })
}

/** A supervisor stand-in that answers with the given stamp and browser bridge. */
async function fakeSupervisor(props: {
  root: string
  stamp: string
  bridge: string
}): Promise<{ methods: string[]; close: () => Promise<void>; directory: string }> {
  const hash = createHash('sha256').update(props.root).digest('hex').slice(0, 24)
  const directory = join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`)
  await mkdir(directory, { mode: 0o700 })
  const methods: string[] = []
  const server = createServer((socket) => {
    socket.once('data', (data) => {
      const message = JSON.parse(data.toString()) as { method: string }
      methods.push(message.method)
      const value =
        message.method === 'ping'
          ? props.root
          : message.method === 'stamp'
            ? props.stamp
            : message.method === 'bridge'
              ? props.bridge
              : message.method === 'restart'
                ? { restarted: true }
                : { answered: true }
      socket.end(`${JSON.stringify({ value })}\n`, () => {
        if (message.method === 'restart') server.close()
      })
    })
  })
  await new Promise<void>((resolve) => server.listen(join(directory, 'socket'), resolve))
  return {
    methods,
    directory,
    close: () =>
      new Promise<void>((resolve) =>
        server.listening ? server.close(() => resolve()) : resolve(),
      ),
  }
}

/** A TCP listener standing in for a running app's browser bridge. */
async function liveBridge(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((socket) => socket.end())
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

const instanceEnv = [
  'AGENT_CENTER_URL',
  'AGENT_CENTER_BROWSER_CONTROL_URL',
  'AGENT_CENTER_BROWSER_CONTROL_TOKEN',
  'AGENT_CENTER_INSPECTOR_URL',
] as const
async function withInstanceEnv<T>(
  values: Partial<Record<(typeof instanceEnv)[number], string>>,
  action: () => Promise<T>,
): Promise<T> {
  const prior = Object.fromEntries(instanceEnv.map((key) => [key, process.env[key]]))
  for (const key of instanceEnv) {
    if (values[key] === undefined) delete process.env[key]
    else process.env[key] = values[key]
  }
  try {
    return await action()
  } finally {
    for (const key of instanceEnv) {
      if (prior[key] === undefined) delete process.env[key]
      else process.env[key] = prior[key]
    }
  }
}

test('two servers for one repository share its supervisor instead of restarting it', async () => {
  // The desktop app and an Agent Center preview of the same repository set
  // their own URLs and browser bridges. Neither may treat the other's
  // supervisor as outdated, or each restart drops the other's requests.
  const fixture = await createTempRepository()
  const appBridge = await liveBridge()
  const previewBridge = await liveBridge()
  const appStamp = await withInstanceEnv(
    {
      AGENT_CENTER_URL: 'http://127.0.0.1:50018',
      AGENT_CENTER_BROWSER_CONTROL_URL: appBridge.url,
      AGENT_CENTER_BROWSER_CONTROL_TOKEN: 'app-token',
    },
    () => runtimeStamp({}),
  )
  const fake = await fakeSupervisor({
    root: fixture.root,
    stamp: appStamp,
    bridge: appBridge.url,
  })
  try {
    await withInstanceEnv(
      {
        AGENT_CENTER_URL: 'http://127.0.0.1:5173',
        AGENT_CENTER_BROWSER_CONTROL_URL: previewBridge.url,
        AGENT_CENTER_BROWSER_CONTROL_TOKEN: 'preview-token',
        AGENT_CENTER_INSPECTOR_URL: 'http://127.0.0.1:5173',
      },
      async () => {
        assert.equal(await runtimeStamp({}), appStamp)
        const value = await createConversationRuntimeSupervisor({
          root: fixture.root,
        }).inspect({ conversationId: 'shared' })
        assert.deepEqual(value, { answered: true })
      },
    )
    assert.ok(!fake.methods.includes('restart'), fake.methods.join(','))
    assert.equal(fake.methods.at(-1), 'conversationInspect')
  } finally {
    await fake.close()
    await rm(fake.directory, { recursive: true, force: true })
    await appBridge.close()
    await previewBridge.close()
    await fixture.cleanup()
  }
})

test('a supervisor whose browser bridge has gone away is replaced', async () => {
  // After the app restarts, the supervisor it left behind still points agents
  // at the old app's bridge. The new app replaces it once it is idle.
  const fixture = await createTempRepository()
  const gone = await liveBridge()
  const goneUrl = gone.url
  await gone.close()
  const current = await liveBridge()
  const fake = await fakeSupervisor({
    root: fixture.root,
    stamp: await runtimeStamp({}),
    bridge: goneUrl,
  })
  try {
    await withInstanceEnv({ AGENT_CENTER_BROWSER_CONTROL_URL: current.url }, () =>
      createConversationRuntimeSupervisor({ root: fixture.root })
        .inspect({ conversationId: 'missing' })
        .catch(() => undefined),
    )
    assert.deepEqual(fake.methods.slice(0, 4), ['ping', 'stamp', 'bridge', 'restart'])
    assert.ok(!fake.methods.includes('conversationInspect'))
  } finally {
    await stopSupervisor({ root: fixture.root })
    await fake.close()
    await rm(fake.directory, { recursive: true, force: true })
    await current.close()
    await fixture.cleanup()
  }
})

test('restarting the supervisor answers every request already in flight', async () => {
  const fixture = await createTempRepository()
  const runtime = createConversationRuntimeSupervisor({ root: fixture.root })
  try {
    const { type } = await createAgentType({
      root: fixture.root,
      input: {
        name: 'Restart',
        description: 'Restart test',
        systemPrompt: 'Help.',
        defaultModelId: 'gpt-6.1-terra',
        defaultEffort: 'high',
      },
    })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, title: 'Restart', modelId: 'gpt-6.1-terra' },
    })
    await runtime.inspect({ conversationId: conversation.id })
    // Requests keep arriving while the supervisor is replaced, as they do from
    // a page that polls. None may fail with a dropped connection.
    let polling = true
    const failures: string[] = []
    let answered = 0
    const poll = async () => {
      while (polling) {
        await runtime
          .inspect({ conversationId: conversation.id })
          .then(() => {
            answered += 1
          })
          .catch((error: Error) => failures.push(error.message))
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
    }
    const pollers = Array.from({ length: 3 }, poll)
    let restarted = false
    try {
      await new Promise((resolve) => setTimeout(resolve, 100))
      // A conversation request holds its lock, so the supervisor refuses to
      // restart mid-request; retry until the restart lands between requests.
      for (let attempt = 0; attempt < 200 && !restarted; attempt++) {
        restarted = await restartRuntimeSupervisor({ root: fixture.root }).then(
          () => true,
          () => false,
        )
      }
      await new Promise((resolve) => setTimeout(resolve, 300))
    } finally {
      polling = false
      await Promise.all(pollers)
    }
    assert.ok(restarted, 'the supervisor never restarted')
    assert.ok(answered > 0)
    assert.deepEqual(failures, [])
  } finally {
    await stopSupervisor({ root: fixture.root })
    await fixture.cleanup()
  }
})
