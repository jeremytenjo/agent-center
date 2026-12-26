import { flushActivityQueue } from '../src/core/activity/activityQueue/activityQueue'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import {
  listActivityEvents,
  readDevelopmentSession,
} from '../src/core/activity/activityStorage/activityStorage'
import assert from 'node:assert/strict'
import { chmod, cp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { approveSection } from '../src/core/approvals/approveSection/approveSection'
import test from 'node:test'
import { createServer } from 'vite'
import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import { createAgentRunner } from '../src/server/agents/agentRunner/agentRunner'
import { reserveRun, updateRun } from '../src/core/agents/agentRuns/agentRuns'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { baseFeatureInput, createTempRepository } from './helpers/fixtures'

const fake = `#!/usr/bin/env node
const readline = require('node:readline');
const fs = require('node:fs');
const path = require('node:path');
let thread = '';
const save = () => fs.writeFileSync(path.join(process.cwd(), thread + '.json'), JSON.stringify(history));
let history = { id: '', turns: [] };
readline.createInterface({input:process.stdin}).on('line', line => {
 const m = JSON.parse(line); if (!m.id) return;
 const reply = result => console.log(JSON.stringify({id:m.id,result}));
 if (m.method === 'initialize') reply({});
 else if (m.method === 'account/read') reply({account:{type:'test'},requiresOpenaiAuth:true});
 else if (m.method === 'thread/start') { thread = require('node:crypto').randomUUID(); history = {id:thread,turns:[]}; save(); reply({thread:history}); }
 else if (m.method === 'thread/resume') { thread = m.params.threadId; history = JSON.parse(fs.readFileSync(path.join(process.cwd(),thread+'.json'))); reply({thread:history}); }
 else if (m.method === 'thread/read') reply({thread:history});
 else if ((m.method === 'turn/start' || m.method === 'turn/steer') && m.params.input[0].text === 'reject') { console.log(JSON.stringify({id:m.id,error:{message:'rejected'}})); }
 else if (m.method === 'turn/start' || m.method === 'turn/steer') { history.turns.push({items:[{id:require('node:crypto').randomUUID(),type:'userMessage',content:m.params.input}]}); save(); reply({turn:{id:'turn-1'}}); console.log(JSON.stringify({method:'item/agentMessage/delta',params:{delta:'working'}})); }
});`

test('reserves one approved ready run atomically without claiming or verifying the task', async () => {
  const fixture = await createTempRepository()
  try {
    const results = await Promise.allSettled([
      reserveRun({ root: fixture.root, featureId: fixture.featureId, taskId: 'T-01' }),
      reserveRun({ root: fixture.root, featureId: fixture.featureId, taskId: 'T-01' }),
    ])
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.agentRuns?.length, 1)
    assert.equal(state.tasks['T-01'], undefined)
    assert.equal(state.plan.approvedPlanVersion, fixture.planVersion)
  } finally {
    await fixture.cleanup()
  }
})

test('unapproved plans and runtime startup failures do not claim tasks', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    await assert.rejects(
      reserveRun({ root: fixture.root, featureId: fixture.featureId, taskId: 'T-01' }),
    )
  } finally {
    await fixture.cleanup()
  }
  const approved = await createTempRepository()
  const runner = createAgentRunner({
    root: approved.root,
    command: join(approved.root, 'missing-codex'),
  })
  try {
    await assert.rejects(runner.launch({ featureId: approved.featureId, taskId: 'T-01' }))
    const { state } = await readFeatureState({
      featureId: approved.featureId,
      stateFile: approved.stateFile,
    })
    assert.equal(state.agentRuns?.[0].status, 'failed')
    assert.equal(state.tasks['T-01'], undefined)
  } finally {
    runner.close()
    await approved.cleanup()
  }
})

test('streams, delivers and resumes the same thread after restart', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fake)
  await chmod(executable, 0o755)
  const runner = createAgentRunner({ root: fixture.root, command: executable })
  let second: ReturnType<typeof createAgentRunner> | undefined
  try {
    const { run } = await runner.launch({ featureId: fixture.featureId, taskId: 'T-01' })
    await runner.send({
      featureId: fixture.featureId,
      runId: run.id,
      message: 'Continue with the tests',
    })
    const first = await runner.inspect({ featureId: fixture.featureId, runId: run.id })
    assert.equal(first.history.turns.length, 2)
    assert.match(first.progress, /working/)
    runner.close()
    second = createAgentRunner({ root: fixture.root, command: executable })
    const deadline = Date.now() + 5_000
    let resumed = await second.inspect({ featureId: fixture.featureId, runId: run.id })
    while (resumed.run.status === 'running' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25))
      resumed = await second.inspect({ featureId: fixture.featureId, runId: run.id })
    }
    assert.equal(resumed.run.status, 'interrupted')
    assert.equal(resumed.run.threadId, run.threadId)
    assert.equal(resumed.history.turns.length, 2)
    await second.send({ featureId: fixture.featureId, runId: run.id, message: 'Resume' })
    const after = await second.inspect({ featureId: fixture.featureId, runId: run.id })
    assert.equal(after.history.turns.length, 3)
  } finally {
    runner.close()
    second?.close()
    await fixture.cleanup()
  }
})

test('sequential tasks reuse the feature thread and reject concurrent runs', async () => {
  const input = baseFeatureInput()
  const firstTask = input.tasks![0]
  input.tasks = [
    firstTask,
    {
      ...firstTask,
      id: 'T-02',
      title: 'Second task',
      files: [{ path: 'src/second.ts', operation: 'create' }],
    },
  ]
  const fixture = await createTempRepository({ feature: input })
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fake)
  await chmod(executable, 0o755)
  let runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const first = await runner.launch({ featureId: fixture.featureId, taskId: 'T-01' })
    await assert.rejects(runner.launch({ featureId: fixture.featureId, taskId: 'T-02' }))
    runner.close()
    await new Promise((resolve) => setTimeout(resolve, 100))
    await updateRun({
      root: fixture.root,
      featureId: fixture.featureId,
      runId: first.run.id,
      patch: { status: 'completed' },
    })
    runner = createAgentRunner({ root: fixture.root, command: executable })
    const second = await runner.launch({ featureId: fixture.featureId, taskId: 'T-02' })
    assert.equal(first.run.threadId, second.run.threadId)
    await runner.send({
      featureId: fixture.featureId,
      runId: second.run.id,
      message: 'Shared context',
    })
    await assert.rejects(
      runner.send({
        featureId: fixture.featureId,
        runId: second.run.id,
        message: 'reject',
      }),
    )
    const secondHistory = await runner.inspect({
      featureId: fixture.featureId,
      runId: second.run.id,
    })
    assert.match(JSON.stringify(secondHistory.history), /Shared context/)
    assert.doesNotMatch(JSON.stringify(secondHistory.history), /reject/)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('HTTP launch and message endpoints enforce input and retain run state', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'codex')
  await writeFile(executable, fake)
  await chmod(executable, 0o755)
  const originalPath = process.env.PATH
  const originalCodexCommand = process.env.AC_CODEX_COMMAND
  process.env.PATH = `${fixture.root}:${originalPath ?? ''}`
  process.env.AC_CODEX_COMMAND = executable
  const server = await createServer({
    configFile: false,
    root: fixture.root,
    plugins: [agentCenterApiPlugin({ root: fixture.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const base = `http://127.0.0.1:${address.port}`
    const listed = await fetch(`${base}/api/agents`)
    const initial = (await listed.json()) as {
      runs: unknown[]
      features: { id: string }[]
    }
    assert.equal(initial.runs.length, 0)
    assert.ok(initial.features.some((feature) => feature.id === fixture.featureId))
    const featureChat = await fetch(`${base}/api/features/${fixture.featureId}/agent`)
    assert.equal(featureChat.status, 200)
    const featureResult = (await featureChat.json()) as { run: { threadId: string } }
    const launch = await fetch(
      `${base}/api/features/${fixture.featureId}/tasks/T-01/launch`,
      {
        method: 'POST',
      },
    )
    assert.equal(launch.status, 201)
    const result = (await launch.json()) as { run: { id: string; threadId: string } }
    assert.equal(result.run.threadId, featureResult.run.threadId)
    const duplicate = await fetch(
      `${base}/api/features/${fixture.featureId}/tasks/T-01/launch`,
      {
        method: 'POST',
      },
    )
    assert.equal(duplicate.status, 409)
    const invalid = await fetch(
      `${base}/api/features/${fixture.featureId}/agents/${result.run.id}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '' }),
      },
    )
    assert.equal(invalid.status, 400)
    const delivered = await fetch(
      `${base}/api/features/${fixture.featureId}/agents/${result.run.id}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Hello' }),
      },
    )
    assert.equal(delivered.status, 200)
    const inspect = await fetch(
      `${base}/api/features/${fixture.featureId}/agents/${result.run.id}`,
    )
    assert.match(JSON.stringify(await inspect.json()), /Hello/)
  } finally {
    await server.close()
    process.env.PATH = originalPath
    if (originalCodexCommand === undefined) delete process.env.AC_CODEX_COMMAND
    else process.env.AC_CODEX_COMMAND = originalCodexCommand
    await fixture.cleanup()
  }
})

test('attachments reach the feature thread and remain readable after restart', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fake)
  await chmod(executable, 0o755)
  let runner = createAgentRunner({ root: fixture.root, command: executable })
  let attachmentPath = ''
  try {
    const { run } = await runner.launch({ featureId: fixture.featureId, taskId: 'T-01' })
    await runner.send({
      featureId: fixture.featureId,
      runId: run.id,
      message: 'Read this',
      attachments: [
        { name: 'notes.txt', data: Buffer.from('Important details').toString('base64') },
      ],
    })
    const first = await runner.inspect({ featureId: fixture.featureId, runId: run.id })
    const text = first.history.turns[1].items[0].content[0].text as string
    attachmentPath = text.split('Attached file notes.txt: ')[1]
    assert.equal(await readFile(attachmentPath, 'utf8'), 'Important details')
    await assert.rejects(
      runner.send({
        featureId: fixture.featureId,
        runId: run.id,
        message: 'Bad',
        attachments: [{ name: 'bad', data: '!!' }],
      }),
    )
    runner.close()
    await new Promise((resolve) => setTimeout(resolve, 100))
    runner = createAgentRunner({ root: fixture.root, command: executable })
    const resumed = await runner.inspect({ featureId: fixture.featureId, runId: run.id })
    assert.match(JSON.stringify(resumed.history), /notes.txt/)
    assert.equal(await readFile(attachmentPath, 'utf8'), 'Important details')
  } finally {
    runner.close()
    if (attachmentPath) await rm(attachmentPath, { force: true })
    await fixture.cleanup()
  }
})

test('different features use isolated conversations', async () => {
  const first = await createTempRepository({ id: 'feature-one' })
  const second = await createTempRepository({ id: 'feature-two' })
  const executable = join(first.root, 'fake-codex')
  await cp(
    join(second.root, 'features', second.featureId),
    join(first.root, 'features', second.featureId),
    { recursive: true },
  )
  await writeFile(executable, fake)
  await chmod(executable, 0o755)
  const runner = createAgentRunner({ root: first.root, command: executable })
  try {
    const one = await runner.launch({ featureId: first.featureId, taskId: 'T-01' })
    const two = await runner.launch({ featureId: second.featureId, taskId: 'T-01' })
    assert.notEqual(one.run.threadId, two.run.threadId)
    await runner.send({
      featureId: first.featureId,
      runId: one.run.id,
      message: 'Private feature context',
    })
    const other = await runner.inspect({ featureId: second.featureId, runId: two.run.id })
    assert.doesNotMatch(JSON.stringify(other.history), /Private feature context/)
  } finally {
    runner.close()
    await first.cleanup()
    await second.cleanup()
  }
})

test('a feature can chat before any task and later reuse that conversation', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fake)
  await chmod(executable, 0o755)
  let runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const [first, second] = await Promise.all([
      runner.inspectFeature({ featureId: fixture.featureId }),
      runner.inspectFeature({ featureId: fixture.featureId }),
    ])
    assert.equal(first.run.threadId, second.run.threadId)
    await runner.sendFeature({
      featureId: fixture.featureId,
      message: 'Discuss the feature first',
    })
    const before = await runner.inspectFeature({ featureId: fixture.featureId })
    assert.match(JSON.stringify(before.history), /Discuss the feature first/)
    runner.close()
    await new Promise((resolve) => setTimeout(resolve, 100))
    runner = createAgentRunner({ root: fixture.root, command: executable })
    const resumed = await runner.inspectFeature({ featureId: fixture.featureId })
    assert.match(JSON.stringify(resumed.history), /Discuss the feature first/)
    const launched = await runner.launch({ featureId: fixture.featureId, taskId: 'T-01' })
    assert.equal(launched.run.threadId, first.run.threadId)
    const after = await runner.inspectFeature({ featureId: fixture.featureId })
    assert.match(JSON.stringify(after.history), /Discuss the feature first/)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('legacy task histories stay separate and accessible', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(executable, fake)
  await chmod(executable, 0o755)
  let runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const legacy = await runner.launch({ featureId: fixture.featureId, taskId: 'T-01' })
    runner.close()
    await new Promise((resolve) => setTimeout(resolve, 100))
    await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => {
        const {
          featureAgentThreadId: _legacyThread,
          featureAgents: _legacyAgents,
          activeFeatureAgentId: _legacyActive,
          ...withoutFeatureThread
        } = state
        return {
          state: {
            ...withoutFeatureThread,
            agentRuns: state.agentRuns?.map((run) => ({
              ...run,
              status: 'completed' as const,
            })),
          },
          result: null,
        }
      },
    })
    runner = createAgentRunner({ root: fixture.root, command: executable })
    const current = await runner.launch({ featureId: fixture.featureId, taskId: 'T-01' })
    assert.notEqual(current.run.threadId, legacy.run.threadId)
    const old = await runner.inspect({
      featureId: fixture.featureId,
      runId: legacy.run.id,
    })
    assert.equal(old.history.id, legacy.run.threadId)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})

test('ready work remains launchable after prior attempts', async () => {
  const fixture = await createTempRepository()
  try {
    await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => ({
        state: {
          ...state,
          tasks: {
            'T-01': {
              status: 'todo',
              updatedAt: new Date().toISOString(),
              history: Array.from({ length: 3 }, () => ({
                from: 'todo',
                to: 'in_progress' as const,
                at: new Date().toISOString(),
                actor: 'test',
              })),
            },
          },
        },
        result: null,
      }),
    })
    const { run } = await reserveRun({
      root: fixture.root,
      featureId: fixture.featureId,
      taskId: 'T-01',
    })
    assert.equal(run.status, 'starting')
  } finally {
    await fixture.cleanup()
  }
})

test('late exit notifications cannot overwrite a terminal run result', async () => {
  const fixture = await createTempRepository()
  try {
    const { run } = await reserveRun({
      root: fixture.root,
      featureId: fixture.featureId,
      taskId: 'T-01',
    })
    await updateRun({
      root: fixture.root,
      featureId: fixture.featureId,
      runId: run.id,
      patch: { status: 'completed' },
    })
    const result = await updateRun({
      root: fixture.root,
      featureId: fixture.featureId,
      runId: run.id,
      expectedStatuses: ['starting', 'running'],
      patch: { status: 'interrupted' },
    })
    assert.equal(result.run.status, 'completed')
  } finally {
    await fixture.cleanup()
  }
})

test('start implementation rejects an unapproved feature with a conflict response', async () => {
  const fixture = await createTempRepository({ approved: false })
  const server = await createServer({
    configFile: false,
    root: fixture.root,
    plugins: [agentCenterApiPlugin({ root: fixture.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/features/${fixture.featureId}/start-implementation`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
    )
    assert.equal(response.status, 409)
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      'E_INVALID_TRANSITION',
    )
  } finally {
    await server.close()
    await fixture.cleanup()
  }
})

test('concurrent implementation starts reserve only one agent', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-implementation-codex')
  await writeFile(executable, fake)
  await chmod(executable, 0o755)
  const original = process.env.AC_CODEX_COMMAND
  process.env.AC_CODEX_COMMAND = executable
  await mutateFeatureState({
    featureId: fixture.featureId,
    stateFile: fixture.stateFile,
    mutate: (state) => {
      const next = (
        ['summary', 'flow', 'architecture', 'tasks', 'evals'] as const
      ).reduce(
        (current, section) =>
          approveSection({
            feature: fixture.feature,
            state: current,
            section,
            planVersion: fixture.planVersion,
            approvedBy: 'Test fixture',
          }).state,
        state,
      )
      return { state: next, result: {} }
    },
  })
  const server = await createServer({
    configFile: false,
    root: fixture.root,
    plugins: [agentCenterApiPlugin({ root: fixture.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const url = `http://127.0.0.1:${address.port}/api/features/${fixture.featureId}/start-implementation`
    const start = () =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
    const responses = await Promise.all([start(), start()])
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409])
    const success = responses.find((response) => response.status === 200)!
    assert.equal(((await success.json()) as { started: boolean }).started, true)
    const { state } = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(
      state.featureAgents?.filter((agent) => agent.name === 'Implementer').length,
      1,
    )
  } finally {
    await server.close()
    const hash = createHash('sha256').update(fixture.root).digest('hex').slice(0, 24)
    const owner = await readFile(
      join(tmpdir(), `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`, 'owner.json'),
      'utf8',
    )
      .then((data) => JSON.parse(data) as { root: string; pid: number })
      .catch(() => null)
    if (owner?.root === fixture.root && owner.pid > 1) {
      try {
        process.kill(owner.pid, 'SIGTERM')
      } catch {
        /* Already stopped. */
      }
    }
    if (original === undefined) delete process.env.AC_CODEX_COMMAND
    else process.env.AC_CODEX_COMMAND = original
    await fixture.cleanup()
  }
})

test('captures a feature task run and native Codex response against the same development session', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(
    executable,
    fake.replace(
      "console.log(JSON.stringify({method:'item/agentMessage/delta',params:{delta:'working'}}));",
      `console.log(JSON.stringify({method:'item/completed',params:{item:{id:'native-reply',type:'agentMessage',text:'private feature response'}}}));
    console.log(JSON.stringify({method:'turn/completed',params:{turn:{id:'turn-1',status:'completed'}}}));`,
    ),
    { mode: 0o755 },
  )
  const runner = createAgentRunner({ root: fixture.root, command: executable })
  try {
    const { run } = await runner.launch({ featureId: fixture.featureId, taskId: 'T-01' })
    const { project } = await resolveActivityProject({ root: fixture.root })
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      const { events } = listActivityEvents({ project, featureId: fixture.featureId })
      if (events.some((event) => event.type === 'session_completed')) break
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    await flushActivityQueue({ root: fixture.root }).flushed
    const { events } = listActivityEvents({ project, featureId: fixture.featureId })
    const reply = events.find((event) => event.type === 'agent_response')!
    const completed = events.filter((event) => event.type === 'session_completed')
    assert.equal(completed.length, 1)
    assert.equal(reply.reference?.id, 'native-reply')
    assert.equal(reply.agentId, run.agentId)
    assert.equal(reply.taskId, 'T-01')
    assert.equal(reply.planVersion, fixture.planVersion)
    assert.equal(reply.sessionId, completed[0]?.sessionId)
    const { session } = readDevelopmentSession({ project, sessionId: reply.sessionId! })
    assert.equal(session?.runId, run.id)
    assert.equal(session?.harness, 'codex')
    assert.equal(session?.nativeSessionId, run.threadId)
    assert.doesNotMatch(JSON.stringify(events), /private feature response/)
  } finally {
    runner.close()
    await fixture.cleanup()
  }
})
