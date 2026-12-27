import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import test from 'node:test'

import {
  createConversationRuntimeSupervisor,
  createRuntimeSupervisor,
} from '../src/server/agents/runtimeRecovery/supervisor'
import { createTempRepository } from './helpers/fixtures'
import {
  fakeCodex,
  fakeDsh,
  fakeFailingCodex,
  stopSupervisor,
  waitFor,
} from './helpers/agentRuntimeRecovery'

test('simultaneous sends cannot start two DeepSeek writers', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-concurrent-dsh')
  await writeFile(executable, fakeDsh)
  await chmod(executable, 0o755)
  const priorKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
  const runtime = createRuntimeSupervisor({ root: fixture.root, dshCommand: executable })
  try {
    const results = await Promise.allSettled([
      runtime.sendFeature({
        featureId: fixture.featureId,
        message: 'first',
        model: 'deepseek-flash',
      }),
      runtime.sendFeature({
        featureId: fixture.featureId,
        message: 'second',
        model: 'deepseek-flash',
      }),
    ])
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1)
  } finally {
    await stopSupervisor({ root: fixture.root })
    if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = priorKey
    await fixture.cleanup()
  }
})

test('a lost Codex supervisor does not resume an uncertain live session', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-long-codex')
  const launches = join(fixture.root, 'codex-launches.txt')
  const program = `require('node:fs').appendFileSync(${JSON.stringify(launches)}, 'launch\\n')\nprocess.stdin.on('end', () => setTimeout(() => process.exit(0), 20000))\n${fakeCodex.replace('#!/usr/bin/env node\n', '').replace('},1500)', '},20000)')}`
  await writeFile(executable, `#!/usr/bin/env node\n${program}`)
  await chmod(executable, 0o755)
  const options = { root: fixture.root, command: executable }
  let oldPid = 0
  try {
    const first = createRuntimeSupervisor(options)
    await first.sendFeature({ featureId: fixture.featureId, message: 'Do work' })
    const hash = createHash('sha256').update(fixture.root).digest('hex').slice(0, 24)
    const ownerPath = join(
      tmpdir(),
      `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`,
      'owner.json',
    )
    oldPid = JSON.parse(await readFile(ownerPath, 'utf8')).pid as number
    process.kill(oldPid, 'SIGKILL')
    await new Promise((resolve) => setTimeout(resolve, 300))
    const next = createRuntimeSupervisor(options)
    const observed = await next.inspectFeature({ featureId: fixture.featureId })
    assert.match(observed.runtimeError ?? '', /may still be running/)
    await assert.rejects(
      next.sendFeature({ featureId: fixture.featureId, message: 'repeat' }),
      /earlier supervisor may still own/,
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
    await fixture.cleanup()
  }
})

test('failed responses are reported as failed and journal excludes messages and credentials', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-error-dsh')
  await writeFile(
    executable,
    `#!/usr/bin/env node\nprocess.stdin.resume(); process.stdin.on('end', () => setTimeout(() => console.log(JSON.stringify({type:'final',reason:{kind:'error',error:{message:'provider failed'}}})), 100))\n`,
  )
  await chmod(executable, 0o755)
  const codexExecutable = join(fixture.root, 'fake-codex')
  await writeFile(codexExecutable, fakeCodex)
  await chmod(codexExecutable, 0o755)
  const priorKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'super-secret-runtime-key'
  const runtime = createRuntimeSupervisor({
    root: fixture.root,
    dshCommand: executable,
    command: codexExecutable,
  })
  try {
    await runtime.sendFeature({
      featureId: fixture.featureId,
      message: 'sensitive prompt text',
      model: 'deepseek-flash',
    })
    await waitFor({
      check: async () =>
        (await runtime.inspectFeature({ featureId: fixture.featureId })).run.status ===
        'failed',
    })
    const journalDirectory = join(fixture.root, '.agent-center', 'agent-runtime')
    const entries = await readdir(journalDirectory)
    assert.equal(entries.length, 1)
    const journal = await readFile(join(journalDirectory, entries[0]), 'utf8')
    assert.doesNotMatch(journal, /super-secret-runtime-key|sensitive prompt text/)
    assert.equal(JSON.parse(journal).status, 'failed')
  } finally {
    await stopSupervisor({ root: fixture.root })
    if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = priorKey
    await fixture.cleanup()
  }
})

test('a failed Codex feature turn records the reason and settles the journal as failed', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-failing-codex')
  await writeFile(executable, fakeFailingCodex)
  await chmod(executable, 0o755)
  const runtime = createRuntimeSupervisor({ root: fixture.root, command: executable })
  const items = async (): Promise<{ type?: string; text?: string }[]> => {
    const conversation = await runtime.inspectFeature({ featureId: fixture.featureId })
    return (
      conversation.history?.turns?.flatMap(
        (turn: { items: { type?: string; text?: string }[] }) => turn.items,
      ) ?? []
    )
  }
  try {
    await runtime.sendFeature({ featureId: fixture.featureId, message: 'Hello' })
    await waitFor({
      check: async () => {
        const conversation = await runtime.inspectFeature({
          featureId: fixture.featureId,
        })
        return (
          !conversation.busy &&
          (await items()).some((item) => item.type === 'errorMessage')
        )
      },
    })
    assert.match(
      String((await items()).find((item) => item.type === 'errorMessage')?.text),
      /usage limit/,
    )
    // The transcript has the failure, so it must not look like an interrupted run.
    assert.equal(
      (await runtime.inspectFeature({ featureId: fixture.featureId })).runtimeError,
      null,
    )

    const journalDirectory = join(fixture.root, '.agent-center', 'agent-runtime')
    await waitFor({
      check: async () => {
        const entries = await readdir(journalDirectory).catch(() => [] as string[])
        if (entries.length === 0) return false
        const journal = JSON.parse(
          await readFile(join(journalDirectory, entries[0]), 'utf8'),
        ) as {
          status?: string
        }
        return journal.status === 'failed'
      },
    })
  } finally {
    await stopSupervisor({ root: fixture.root })
    await fixture.cleanup()
  }
})

test('refuses a runtime journal directory redirected outside the repository', async () => {
  const fixture = await createTempRepository()
  const outside = await mkdtemp(join(tmpdir(), 'runtime-outside-'))
  const executable = join(fixture.root, 'fake-boundary-dsh')
  await writeFile(executable, fakeDsh)
  await chmod(executable, 0o755)
  await symlink(outside, join(fixture.root, '.agent-center'))
  const priorKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
  const runtime = createRuntimeSupervisor({ root: fixture.root, dshCommand: executable })
  try {
    await assert.rejects(
      runtime.sendFeature({
        featureId: fixture.featureId,
        message: 'hello',
        model: 'deepseek-flash',
      }),
      /runtime storage|runtime journal/i,
    )
    assert.deepEqual(await readdir(outside), [])
  } finally {
    await stopSupervisor({ root: fixture.root })
    if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = priorKey
    await fixture.cleanup()
    await rm(outside, { recursive: true, force: true })
  }
})

test('does not remove an unowned supervisor socket path', async () => {
  const fixture = await createTempRepository()
  const hash = createHash('sha256').update(fixture.root).digest('hex').slice(0, 24)
  const directory = join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`)
  await mkdir(directory, { mode: 0o700 })
  const marker = join(directory, 'socket')
  await writeFile(marker, 'do not remove')
  try {
    const runtime = createRuntimeSupervisor({ root: fixture.root })
    await assert.rejects(
      runtime.inspectFeature({ featureId: fixture.featureId }),
      /ownership is unknown/,
    )
    assert.equal(await readFile(marker, 'utf8'), 'do not remove')
  } finally {
    await rm(directory, { recursive: true, force: true })
    await fixture.cleanup()
  }
})

test('reports an actionable error when an older supervisor lacks conversation operations', async () => {
  const fixture = await createTempRepository()
  const hash = createHash('sha256').update(fixture.root).digest('hex').slice(0, 24)
  const directory = join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`)
  await mkdir(directory, { mode: 0o700 })
  const server = createServer((socket) => {
    socket.once('data', (data) => {
      const message = JSON.parse(data.toString()) as { method: string }
      // The running supervisor serializes failures as objects, not bare strings.
      socket.end(
        `${JSON.stringify(message.method === 'ping' ? { value: fixture.root } : { error: { message: 'Unknown agent runtime operation.' } })}\n`,
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(join(directory, 'socket'), resolve))
  try {
    await assert.rejects(
      createConversationRuntimeSupervisor({ root: fixture.root }).inspect({
        conversationId: 'test',
      }),
      /supervisor is out of date.*active agents finish/i,
    )
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(directory, { recursive: true, force: true })
    await fixture.cleanup()
  }
})

async function fakeOutdatedSupervisor(props: {
  root: string
  busy: boolean
}): Promise<{ methods: string[]; close: () => Promise<void>; directory: string }> {
  const hash = createHash('sha256').update(props.root).digest('hex').slice(0, 24)
  const directory = join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`)
  await mkdir(directory, { mode: 0o700 })
  const methods: string[] = []
  const server = createServer((socket) => {
    socket.once('data', (data) => {
      const message = JSON.parse(data.toString()) as { method: string }
      methods.push(message.method)
      if (message.method === 'ping')
        socket.end(`${JSON.stringify({ value: props.root })}\n`)
      else if (message.method === 'stamp')
        socket.end(`${JSON.stringify({ value: 'built-from-older-code' })}\n`)
      else if (message.method === 'restart' && !props.busy)
        socket.end(`${JSON.stringify({ value: { restarted: true } })}\n`, () =>
          server.close(),
        )
      else
        socket.end(
          `${JSON.stringify({ error: { message: props.busy ? 'An agent is still running.' : 'Unknown agent runtime operation.' } })}\n`,
        )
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

test('an idle supervisor started from older code or settings is replaced', async () => {
  const fixture = await createTempRepository()
  const fake = await fakeOutdatedSupervisor({ root: fixture.root, busy: false })
  try {
    const result = await createConversationRuntimeSupervisor({ root: fixture.root })
      .inspect({ conversationId: 'missing' })
      .catch((error: Error) => error)
    assert.deepEqual(fake.methods.slice(0, 3), ['ping', 'stamp', 'restart'])
    // The request reached a freshly started supervisor, not the outdated one.
    assert.ok(!fake.methods.includes('conversationInspect'))
    assert.doesNotMatch(String(result), /out of date/)
  } finally {
    await stopSupervisor({ root: fixture.root })
    await fake.close()
    await rm(fake.directory, { recursive: true, force: true })
    await fixture.cleanup()
  }
})

test('a busy outdated supervisor keeps running its agents', async () => {
  const fixture = await createTempRepository()
  const fake = await fakeOutdatedSupervisor({ root: fixture.root, busy: true })
  try {
    await assert.rejects(
      createConversationRuntimeSupervisor({ root: fixture.root }).inspect({
        conversationId: 'test',
      }),
    )
    assert.deepEqual(fake.methods, ['ping', 'stamp', 'restart', 'conversationInspect'])
  } finally {
    await fake.close()
    await rm(fake.directory, { recursive: true, force: true })
    await fixture.cleanup()
  }
})
