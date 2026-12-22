import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createProjectSwitchQueue,
  projectIsolation,
} from '../desktop/projects/projectIsolation/projectIsolation'
import {
  projectStorageKey,
  setProjectStorageScope,
} from '../src/utils/project/projectStorage/projectStorage'

test('preview sessions, history, and browser keys are isolated by project', () => {
  const first = projectIsolation({ userData: '/app', project: '/first' })
  const second = projectIsolation({ userData: '/app', project: '/second' })
  assert.notEqual(first.previewPartition, second.previewPartition)
  assert.notEqual(first.historyFile, second.historyFile)
  assert.deepEqual(projectIsolation({ userData: '/app', project: '/first' }), first)
  setProjectStorageScope({ scope: 'first' })
  const key = projectStorageKey({ key: 'draft' })
  setProjectStorageScope({ scope: 'second' })
  assert.notEqual(projectStorageKey({ key: 'draft' }), key)
  setProjectStorageScope({ scope: '' })
})

test('project switches wait for previous operations, including failures', async () => {
  const queue = createProjectSwitchQueue()
  const events: string[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const first = queue.enqueue(async () => {
    events.push('first-start')
    await gate
    events.push('first-end')
    throw new Error('failed')
  })
  const second = queue.enqueue(async () => {
    events.push('second')
  })
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(events, ['first-start'])
  release()
  await assert.rejects(first, /failed/)
  await second
  assert.deepEqual(events, ['first-start', 'first-end', 'second'])
})

test('draft keys distinguish identical feature and agent IDs in different projects', async () => {
  const { agentDraftKey } =
    await import('../src/modules/conversations/lib/agentDrafts/agentDrafts')
  setProjectStorageScope({ scope: 'first-project' })
  const first = agentDraftKey('same-feature', 'new')
  setProjectStorageScope({ scope: 'second-project' })
  const second = agentDraftKey('same-feature', 'new')
  assert.notEqual(first, second)
  setProjectStorageScope({ scope: 'first-project' })
  assert.equal(agentDraftKey('same-feature', 'new'), first)
  setProjectStorageScope({ scope: '' })
})
