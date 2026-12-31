import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  clearComputerUse,
  hasComputerUseMarkers,
  isComputerUseCall,
  markComputerUse,
} from '../src/core/agents/computerUseMarkers/computerUseMarkers'
import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import { computerUseMark } from '../src/server/agents/runtimeActivity/utils/computerUseMark/computerUseMark'
import { journalFor } from '../src/server/agents/runtimeRecovery/runtimeJournal/runtimeJournal'
import {
  anyComputerUse,
  readRunningAgents,
} from '../desktop/tray/runningAgents/runningAgents'

test('computer use calls are recognized for every runtime', () => {
  // Codex names the server from its config key.
  assert.ok(isComputerUseCall({ server: 'agent_center_computer', tool: 'click' }))
  // Claude and the DeepSeek harness prefix the tool with the server.
  assert.ok(
    isComputerUseCall({ server: 'Claude', tool: 'mcp__agent-center-computer__click' }),
  )
  assert.ok(
    isComputerUseCall({ server: 'DeepSeek', tool: 'agent-center-computer.click' }),
  )
  // Antigravity may only report the tool's own name.
  assert.ok(isComputerUseCall({ server: 'Antigravity', tool: 'get_app_state' }))
  assert.ok(isComputerUseCall({ server: 'Antigravity', tool: 'list_apps' }))
  assert.ok(
    !isComputerUseCall({
      server: 'Claude',
      tool: 'mcp__agent-center-browser__browser_click',
    }),
  )
  assert.ok(!isComputerUseCall({ server: 'Claude', tool: 'Bash' }))
})

async function project(t: test.TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-computer-use-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const data = projectDataDirectory({ root })
  t.after(() => rm(data, { recursive: true, force: true }))
  return { root, data }
}

async function writeJournal(props: {
  root: string
  agentId: string
  startedAt: string
  status?: string
}) {
  const file = journalFor(props.root, '@conversation', props.agentId)
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(
    file,
    JSON.stringify({
      version: 1,
      runId: 'run',
      featureId: '@conversation',
      agentId: props.agentId,
      ownerPid: process.pid,
      status: props.status ?? 'running',
      startedAt: props.startedAt,
      updatedAt: props.startedAt,
      events: [],
    }),
  )
}

test('running agents are listed with their titles and marked while they use computer use', async (t) => {
  const { root, data } = await project(t)
  await mkdir(join(data, 'conversations'), { recursive: true })
  await writeFile(
    join(data, 'conversations', 'post-one.json'),
    JSON.stringify({ title: 'Post: Faster builds' }),
  )
  await writeJournal({ root, agentId: 'post-one', startedAt: '2026-12-31T10:00:00.000Z' })
  await writeJournal({ root, agentId: 'other', startedAt: '2026-12-31T10:00:00.000Z' })
  await writeJournal({
    root,
    agentId: 'done',
    startedAt: '2026-12-31T09:00:00.000Z',
    status: 'completed',
  })
  const roots = [{ name: 'storefront', path: root }]
  assert.equal(anyComputerUse({ roots }), false)

  const mark = computerUseMark({ root, agentId: 'post-one' })
  mark.observe({ kind: 'activity', id: '1', type: 'commandExecution', command: 'ls' })
  assert.equal(hasComputerUseMarkers({ root }), false)
  mark.observe({
    kind: 'activity',
    id: '2',
    type: 'mcpToolCall',
    server: 'Claude',
    tool: 'mcp__agent-center-computer__get_app_state',
  })
  assert.equal(anyComputerUse({ roots }), true)
  const { agents } = readRunningAgents({ roots })
  assert.deepEqual(
    agents.map((agent) => [agent.title, agent.computerUse]),
    [
      ['Post: Faster builds', true],
      ['Conversation', false],
    ],
  )

  mark.clear()
  assert.equal(anyComputerUse({ roots }), false)
})

test('a mark left by an earlier run does not count', async (t) => {
  const { root } = await project(t)
  markComputerUse({
    root,
    agentId: 'post-one',
    now: new Date('2026-12-31T09:00:00.000Z'),
  })
  await writeJournal({ root, agentId: 'post-one', startedAt: '2026-12-31T10:00:00.000Z' })
  assert.equal(anyComputerUse({ roots: [{ name: 'storefront', path: root }] }), false)
  clearComputerUse({ root, agentId: 'post-one' })
  assert.equal(hasComputerUseMarkers({ root }), false)
})
