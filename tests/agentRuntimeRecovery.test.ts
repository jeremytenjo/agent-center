import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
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
import { dirname, join } from 'node:path'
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

const fakeDsh = `#!/usr/bin/env node
process.stdin.resume()
process.stdin.on('end', () => {
  console.log(JSON.stringify({type:'session',sessionId:'test-session'}))
  console.log(JSON.stringify({type:'status',phase:'step_start'}))
  setTimeout(() => console.log(JSON.stringify({type:'final',reason:{kind:'completed'},text:'DeepSeek recovered reply'})), 1500)
})
`
const fakeCodex = `#!/usr/bin/env node
const readline=require('node:readline')
let history={id:'test-thread',turns:[]}
readline.createInterface({input:process.stdin}).on('line', line => {
  const m=JSON.parse(line); if (!m.id) return
  const reply=result => console.log(JSON.stringify({id:m.id,result}))
  if(m.method==='initialize') reply({})
  else if(m.method==='account/read') reply({account:{type:'test'},requiresOpenaiAuth:false})
  else if(m.method==='thread/start' || m.method==='thread/resume') reply({thread:history})
  else if(m.method==='thread/read') reply({thread:history})
  else if(m.method==='turn/start') {
    history.turns.push({items:[{id:'u',type:'userMessage',content:m.params.input}]})
    reply({turn:{id:'turn-1'}})
    console.log(JSON.stringify({method:'item/agentMessage/delta',params:{delta:'working'}}))
    setTimeout(() => { history.turns[0].items.push({id:'a',type:'agentMessage',text:'Codex recovered reply'}); console.log(JSON.stringify({method:'turn/completed',params:{turn:{status:'completed'}}})) },1500)
  }
})
`
const fakeFailingCodex = `#!/usr/bin/env node
const readline=require('node:readline')
const thread={id:'fail-thread',turns:[]}
readline.createInterface({input:process.stdin}).on('line', line => {
  const m=JSON.parse(line); if (!m.id) return
  const reply=result => console.log(JSON.stringify({id:m.id,result}))
  if(m.method==='initialize') reply({})
  else if(m.method==='account/read') reply({account:{type:'test'},requiresOpenaiAuth:false})
  else if(m.method==='thread/start' || m.method==='thread/resume') reply({thread})
  else if(m.method==='thread/read') reply({thread})
  else if(m.method==='turn/start') {
    reply({turn:{id:'turn-1'}})
    console.log(JSON.stringify({method:'turn/completed',params:{turn:{id:'turn-1',status:'failed',error:{message:'You have hit your usage limit.'}}}}))
  }
})
`
async function waitFor(props: { check: () => Promise<boolean> }): Promise<void> {
  const deadline = Date.now() + 12000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Timed out waiting for runtime recovery.')
}
async function stopSupervisor(props: { root: string }): Promise<void> {
  const hash = createHash('sha256').update(props.root).digest('hex').slice(0, 24)
  const file = join(
    tmpdir(),
    `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`,
    'owner.json',
  )
  const owner = await readFile(file, 'utf8')
    .then((data) => JSON.parse(data) as { root: string; pid: number })
    .catch(() => null)
  if (owner?.root === props.root && owner.pid > 1) {
    try {
      process.kill(owner.pid, 'SIGTERM')
    } catch {
      /* Already exited. */
    }
  }
}

;(['dsh', 'codex'] as const).forEach((provider) => {
  test(`generic ${provider} conversation reconnects and prevents concurrent writers`, async () => {
    const fixture = await createTempRepository()
    const executable = join(fixture.root, `fake-generic-${provider}`)
    await writeFile(executable, provider === 'dsh' ? fakeDsh : fakeCodex)
    await chmod(executable, 0o755)
    const priorKey = process.env.DEEPSEEK_API_KEY
    process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
    const modelId = provider === 'dsh' ? 'deepseek-flash' : 'gpt-6.1-terra'
    const options = {
      root: fixture.root,
      ...(provider === 'dsh' ? { dshCommand: executable } : { command: executable }),
    }
    try {
      const { type } = await createAgentType({
        root: fixture.root,
        input: {
          name: 'Recovery',
          description: 'Recovery test',
          systemPrompt: 'Help.',
          defaultModelId: modelId,
          defaultEffort: 'high',
        },
      })
      const conversation = await createAgentConversation({
        root: fixture.root,
        input: { typeId: type.id, title: 'Recovery', modelId },
      })
      const first = createConversationRuntimeSupervisor(options)
      const second = createConversationRuntimeSupervisor(options)
      await first.send({ conversationId: conversation.id, message: 'Hello' })
      first.close()
      assert.equal((await second.inspect({ conversationId: conversation.id })).busy, true)
      await assert.rejects(
        second.send({ conversationId: conversation.id, message: 'duplicate' }),
        /still responding/,
      )
      await waitFor({
        check: async () => {
          const state = await second.inspect({ conversationId: conversation.id })
          return (
            !state.busy &&
            state.conversation.messages.some((item) => item.role === 'agent')
          )
        },
      })
      const state = await second.inspect({ conversationId: conversation.id })
      assert.equal(
        state.conversation.messages.filter((item) => item.role === 'agent').length,
        1,
      )
    } finally {
      await stopSupervisor({ root: fixture.root })
      if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
      else process.env.DEEPSEEK_API_KEY = priorKey
      await fixture.cleanup()
    }
  })
})

test('a generic conversation does not start another writer after its supervisor crashes', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-generic-long-dsh')
  await writeFile(
    executable,
    `#!/usr/bin/env node\nprocess.stdin.resume(); process.stdin.on('end', () => { console.log(JSON.stringify({type:'session',sessionId:'long'})); setInterval(() => {}, 1000) })\n`,
  )
  await chmod(executable, 0o755)
  const priorKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
  let oldPid = 0
  try {
    const { type } = await createAgentType({
      root: fixture.root,
      input: {
        name: 'Recovery',
        description: 'Recovery test',
        systemPrompt: 'Help.',
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'high',
      },
    })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, title: 'Recovery' },
    })
    const options = { root: fixture.root, dshCommand: executable }
    await createConversationRuntimeSupervisor(options).send({
      conversationId: conversation.id,
      message: 'Do work',
    })
    const hash = createHash('sha256').update(fixture.root).digest('hex').slice(0, 24)
    const ownerPath = join(
      tmpdir(),
      `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`,
      'owner.json',
    )
    oldPid = (JSON.parse(await readFile(ownerPath, 'utf8')) as { pid: number }).pid
    process.kill(oldPid, 'SIGKILL')
    await new Promise((resolve) => setTimeout(resolve, 300))
    const next = createConversationRuntimeSupervisor(options)
    assert.match(
      (await next.inspect({ conversationId: conversation.id })).runtimeError ?? '',
      /may still be running/,
    )
    await assert.rejects(
      next.send({ conversationId: conversation.id, message: 'duplicate' }),
      /may still own/,
    )
  } finally {
    if (oldPid) {
      try {
        process.kill(-oldPid, 'SIGTERM')
      } catch {
        /* Already exited. */
      }
    }
    await stopSupervisor({ root: fixture.root })
    if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = priorKey
    await fixture.cleanup()
  }
})

for (const provider of ['dsh', 'codex'] as const) {
  test(`${provider} survives an API client reconnect without creating a second writer`, async () => {
    const fixture = await createTempRepository()
    const executable = join(fixture.root, `fake-${provider}`)
    await writeFile(executable, provider === 'dsh' ? fakeDsh : fakeCodex)
    await chmod(executable, 0o755)
    const priorKey = process.env.DEEPSEEK_API_KEY
    process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
    const options = {
      root: fixture.root,
      ...(provider === 'dsh' ? { dshCommand: executable } : { command: executable }),
    }
    const first = createRuntimeSupervisor(options)
    const second = createRuntimeSupervisor(options)
    try {
      await first.sendFeature({
        featureId: fixture.featureId,
        message: 'Hello',
        ...(provider === 'dsh' ? { model: 'deepseek-flash' } : {}),
      })
      first.close()
      const active = await second.inspectFeature({ featureId: fixture.featureId })
      assert.equal(active.busy, true)
      await assert.rejects(
        second.sendFeature({ featureId: fixture.featureId, message: 'duplicate' }),
        /still responding|still starting/,
      )
      const expected =
        provider === 'dsh' ? 'DeepSeek recovered reply' : 'Codex recovered reply'
      await waitFor({
        check: async () => {
          const conversation = await second.inspectFeature({
            featureId: fixture.featureId,
          })
          return (
            !conversation.busy &&
            Boolean(
              conversation.history?.turns?.some((turn: { items: { text?: string }[] }) =>
                turn.items.some((item) => item.text === expected),
              ),
            )
          )
        },
      })
      const conversation = await second.inspectFeature({ featureId: fixture.featureId })
      const items =
        conversation.history?.turns?.flatMap(
          (turn: { items: { text?: string }[] }) => turn.items,
        ) ?? []
      assert.equal(
        items.filter((item: { text?: string }) => item.text === expected).length,
        1,
      )
    } finally {
      await stopSupervisor({ root: fixture.root })
      if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
      else process.env.DEEPSEEK_API_KEY = priorKey
      await fixture.cleanup()
    }
  })
}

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
    await new Promise((resolve) => setTimeout(resolve, 300))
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
    const journalDirectory = join(
      projectDataDirectory({ root: fixture.root }),
      'agent-runtime',
    )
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

    const journalDirectory = join(
      projectDataDirectory({ root: fixture.root }),
      'agent-runtime',
    )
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

test('refuses a runtime journal directory redirected elsewhere by a link', async () => {
  const fixture = await createTempRepository()
  const outside = await mkdtemp(join(tmpdir(), 'runtime-outside-'))
  const executable = join(fixture.root, 'fake-boundary-dsh')
  await writeFile(executable, fakeDsh)
  await chmod(executable, 0o755)
  const dataDirectory = projectDataDirectory({ root: fixture.root })
  await mkdir(dirname(dataDirectory), { recursive: true })
  await rm(dataDirectory, { recursive: true, force: true })
  await symlink(outside, dataDirectory)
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
