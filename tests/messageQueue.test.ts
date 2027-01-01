import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { AgentCenterError, ERROR_CODES } from '../src/core/errors/AgentCenterError'
import { stagedAttachmentsDirectory } from '../src/server/agents/attachments/attachments'
import {
  newQueuedMessage,
  updateTargetQueue,
  type MessageQueueTarget,
} from '../src/server/agents/messageQueue/messageQueueStore/messageQueueStore'
import { watchProjectFileEvents } from '../src/server/projectFileEvents/projectFileEvents'
import { writtenAt } from '../src/modules/conversations/lib/useAdoptLocalQueue/useAdoptLocalQueue'
import { queueIfBusy } from '../src/server/agents/runtimeRecovery/utils/handleConversationMethod/handleConversationMethod'
import { createMessageQueueCoordinator } from '../src/server/agents/runtimeRecovery/utils/messageQueueCoordination/messageQueueCoordination'

const conversation: MessageQueueTarget = { kind: 'conversation', conversationId: 'c-1' }
const featureAgent: MessageQueueTarget = {
  kind: 'featureAgent',
  featureId: 'feature-a',
  agentId: 'agent-one',
}

const withLock = (() => {
  const locks = new Map<string, Promise<unknown>>()
  return async <T>(key: string, action: () => Promise<T>): Promise<T> => {
    const next = (locks.get(key) ?? Promise.resolve()).then(action, action)
    locks.set(
      key,
      next.catch(() => undefined),
    )
    return next
  }
})()

async function setup(props: { send?: (text: string) => Promise<void> } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ac-message-queue-'))
  const busy = new Set<string>()
  const sent: { target: string; text: string; uploads: string[] }[] = []
  const name = (target: MessageQueueTarget) =>
    target.kind === 'conversation' ? target.conversationId : target.agentId
  const queue = createMessageQueueCoordinator({
    root,
    withLock,
    isIdle: (target) => !busy.has(name(target)),
    send: async (target, message) => {
      await props.send?.(message.text)
      sent.push({
        target: name(target),
        text: message.text,
        uploads: message.attachments.map((file) => file.uploadId),
      })
      // A started turn keeps the agent busy until the test finishes it.
      busy.add(name(target))
    },
  })
  return {
    root,
    busy,
    sent,
    queue,
    cleanup: () => rm(root, { recursive: true, force: true }),
  }
}

const enqueue = (text: string, attachments: { name: string; uploadId: string }[] = []) =>
  ({ action: 'enqueue', message: text, attachments }) as const

test('a message queued while the agent is idle is sent at once', async () => {
  const { queue, sent, cleanup } = await setup()
  try {
    const result = await queue.handle(conversation, enqueue('hello'))
    assert.equal(result.delivered, true)
    assert.deepEqual(result.messages, [])
    assert.deepEqual(
      sent.map((item) => item.text),
      ['hello'],
    )
  } finally {
    await cleanup()
  }
})

test('queued messages wait for a busy agent and go one per idle turn, in order', async () => {
  const { queue, sent, busy, cleanup } = await setup()
  try {
    busy.add('c-1')
    await queue.handle(conversation, enqueue('first'))
    const held = await queue.handle(conversation, enqueue('second'))
    assert.equal(held.delivered, false)
    assert.deepEqual(
      held.messages.map((item) => item.text),
      ['first', 'second'],
    )
    await queue.drain()
    assert.equal(sent.length, 0)

    busy.delete('c-1')
    await queue.drain()
    assert.deepEqual(
      sent.map((item) => item.text),
      ['first'],
    )
    // The sent turn keeps the agent busy, so the second waits for it.
    await queue.drain()
    assert.equal(sent.length, 1)

    busy.delete('c-1')
    await queue.drain()
    assert.deepEqual(
      sent.map((item) => item.text),
      ['first', 'second'],
    )
    assert.deepEqual((await queue.view(conversation)).messages, [])
  } finally {
    await cleanup()
  }
})

test('conversations and feature agents keep separate queues', async () => {
  const { queue, sent, busy, cleanup } = await setup()
  try {
    busy.add('c-1')
    await queue.handle(conversation, enqueue('for the conversation'))
    await queue.handle(featureAgent, enqueue('for the feature agent'))
    assert.deepEqual(
      sent.map((item) => [item.target, item.text]),
      [['agent-one', 'for the feature agent']],
    )
    assert.equal((await queue.view(conversation)).messages.length, 1)
  } finally {
    await cleanup()
  }
})

test('a failed send pauses the queue with its reason until the person resumes', async () => {
  let fail = true
  const { queue, sent, cleanup } = await setup({
    send: async () => {
      if (fail) throw new Error('Model is not connected.')
    },
  })
  try {
    const result = await queue.handle(conversation, enqueue('try me'))
    assert.equal(result.delivered, false)
    assert.deepEqual(result.paused, { reason: 'Model is not connected.' })
    assert.deepEqual(
      result.messages.map((item) => item.text),
      ['try me'],
    )
    await queue.drain()
    assert.equal(sent.length, 0)

    fail = false
    const resumed = await queue.handle(conversation, { action: 'resume' })
    assert.equal(resumed.delivered, true)
    assert.equal(resumed.paused, null)
    assert.deepEqual(
      sent.map((item) => item.text),
      ['try me'],
    )
  } finally {
    await cleanup()
  }
})

test('a turn that raced the queue leaves the message first without pausing', async () => {
  let race = true
  const { queue, sent, cleanup } = await setup({
    send: async () => {
      if (!race) return
      race = false
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: 'This conversation is still responding.',
      })
    },
  })
  try {
    const result = await queue.handle(conversation, enqueue('after the race'))
    assert.equal(result.paused, null)
    assert.equal(result.messages.length, 1)
    await queue.drain()
    assert.deepEqual(
      sent.map((item) => item.text),
      ['after the race'],
    )
  } finally {
    await cleanup()
  }
})

test('Stop pauses the queue and queueing another message resumes it', async () => {
  const { queue, sent, busy, cleanup } = await setup()
  try {
    busy.add('c-1')
    await queue.handle(conversation, enqueue('held'))
    await queue.pause(conversation, 'Stopped')
    busy.delete('c-1')
    await queue.drain()
    assert.equal(sent.length, 0)
    assert.deepEqual((await queue.view(conversation)).paused, { reason: 'Stopped' })

    await queue.handle(conversation, enqueue('next'))
    assert.deepEqual(
      sent.map((item) => item.text),
      ['held'],
    )
    assert.equal((await queue.view(conversation)).paused, null)
  } finally {
    await cleanup()
  }
})

test('queued messages can be edited, sent first, or removed with their uploads', async () => {
  const { root, queue, sent, busy, cleanup } = await setup()
  try {
    const staged = stagedAttachmentsDirectory({ root })
    await mkdir(staged, { recursive: true })
    const uploadId = '11111111-2222-3333-4444-555555555555'
    await writeFile(join(staged, uploadId), 'bytes')
    busy.add('c-1')
    await queue.handle(conversation, enqueue('one'))
    await queue.handle(conversation, enqueue('two'))
    const three = await queue.handle(
      conversation,
      enqueue('', [{ name: 'logo.png', uploadId }]),
    )
    assert.deepEqual(three.messages[2].attachments, [{ name: 'logo.png' }])
    const [one, two, withFile] = three.messages

    const edited = await queue.handle(conversation, {
      action: 'update',
      messageId: one.id,
      message: 'one, edited',
    })
    assert.equal(edited.messages[0].text, 'one, edited')
    await assert.rejects(
      queue.handle(conversation, { action: 'update', messageId: two.id, message: ' ' }),
      /needs text or an attachment/,
    )

    const removed = await queue.handle(conversation, {
      action: 'remove',
      messageId: withFile.id,
    })
    assert.equal(removed.messages.length, 2)
    assert.deepEqual(await readdir(staged), [])

    await queue.handle(conversation, { action: 'sendNow', messageId: two.id })
    busy.delete('c-1')
    await queue.drain()
    assert.deepEqual(
      sent.map((item) => item.text),
      ['two'],
    )
    // Another device acting on a message that already left changes nothing.
    const again = await queue.handle(conversation, {
      action: 'remove',
      messageId: two.id,
    })
    assert.deepEqual(
      again.messages.map((item) => item.text),
      ['one, edited'],
    )
    await queue.handle(conversation, { action: 'sendNow', messageId: two.id })
    await assert.rejects(
      queue.handle(conversation, {
        action: 'update',
        messageId: two.id,
        message: 'late',
      }),
      /already sent, so the edit was not saved/,
    )
  } finally {
    await cleanup()
  }
})

test('a retired conversation drops its queue and staged uploads', async () => {
  const { root, queue, busy, cleanup } = await setup()
  try {
    const staged = stagedAttachmentsDirectory({ root })
    await mkdir(staged, { recursive: true })
    const uploadId = 'aaaaaaaa-2222-3333-4444-555555555555'
    await writeFile(join(staged, uploadId), 'bytes')
    busy.add('c-1')
    await queue.handle(conversation, enqueue('note', [{ name: 'a.txt', uploadId }]))
    await queue.removeTarget(conversation)
    assert.deepEqual(await queue.view(conversation), { messages: [], paused: null })
    assert.deepEqual(await readdir(staged), [])
  } finally {
    await cleanup()
  }
})

test('messages queued at once from several devices are all kept, in arrival order', async () => {
  const { queue, sent, busy, cleanup } = await setup()
  try {
    busy.add('c-1')
    const devices = ['mac', 'phone', 'preview']
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        queue.handle(conversation, enqueue(`${devices[index % 3]} ${index}`)),
      ),
    )
    const held = await queue.view(conversation)
    assert.deepEqual(
      held.messages.map((item) => item.text),
      Array.from({ length: 12 }, (_, index) => `${devices[index % 3]} ${index}`),
    )
    for (let turn = 0; turn < 12; turn++) {
      busy.delete('c-1')
      await queue.drain()
    }
    assert.equal(sent.length, 12)
    assert.deepEqual(
      sent.map((item) => item.text),
      held.messages.map((item) => item.text),
    )
  } finally {
    await cleanup()
  }
})

test('a typed message waits behind queued ones, even when the agent is idle', async () => {
  const { queue, sent, busy, cleanup } = await setup()
  try {
    busy.add('c-1')
    await queue.handle(conversation, enqueue('queued on the phone'))
    await queue.pause(conversation, 'Stopped')
    busy.delete('c-1')
    const started: string[] = []
    const result = await queue.sendOrQueue(
      conversation,
      { text: 'typed on the Mac', attachments: [] },
      async () => {
        started.push('typed on the Mac')
        return { delivered: true }
      },
    )
    assert.deepEqual(result, { delivered: false, queued: true })
    assert.deepEqual(started, [])
    await queue.drain()
    busy.delete('c-1')
    await queue.drain()
    assert.deepEqual(
      sent.map((item) => item.text),
      ['queued on the phone', 'typed on the Mac'],
    )
  } finally {
    await cleanup()
  }
})

test('a typed message starts at once on an idle agent, and queues when it is busy', async () => {
  const { queue, sent, busy, cleanup } = await setup()
  try {
    const direct = await queue.sendOrQueue(
      conversation,
      { text: 'now', attachments: [] },
      async () => ({ delivered: true }),
    )
    assert.deepEqual(direct, { delivered: true })
    busy.add('c-1')
    const later = await queue.sendOrQueue(
      conversation,
      { text: 'later', attachments: [] },
      async () => assert.fail('a busy agent must not start a turn'),
    )
    assert.deepEqual(later, { delivered: false, queued: true })
    busy.delete('c-1')
    await queue.drain()
    assert.deepEqual(
      sent.map((item) => item.text),
      ['later'],
    )
  } finally {
    await cleanup()
  }
})

test('a typed message that loses the race to another device queues instead of failing', async () => {
  const { queue, sent, busy, cleanup } = await setup()
  try {
    const result = await queue.sendOrQueue(
      conversation,
      { text: 'second device', attachments: [] },
      async () => {
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: 'This conversation is still responding.',
        })
      },
    )
    assert.deepEqual(result, { delivered: false, queued: true })
    await queue.drain()
    assert.deepEqual(
      sent.map((item) => item.text),
      ['second device'],
    )
    // Any other failure is reported, not queued.
    busy.delete('c-1')
    await assert.rejects(
      queue.sendOrQueue(conversation, { text: 'broken', attachments: [] }, async () => {
        throw new Error('Model is not connected.')
      }),
      /Model is not connected/,
    )
  } finally {
    await cleanup()
  }
})

test('messages a device stored earlier take their place by when they were written', async () => {
  const { queue, busy, cleanup } = await setup()
  try {
    busy.add('c-1')
    await queue.handle(conversation, enqueue('written just now'))
    await queue.handle(conversation, {
      ...enqueue('stored on the phone an hour ago'),
      queuedAt: new Date(Date.now() - 3_600_000).toISOString(),
    })
    await queue.handle(conversation, {
      ...enqueue('clock ahead'),
      queuedAt: new Date(Date.now() + 3_600_000).toISOString(),
    })
    await queue.handle(conversation, { ...enqueue('bad time'), queuedAt: 'yesterday' })
    assert.deepEqual(
      (await queue.view(conversation)).messages.map((item) => item.text),
      ['stored on the phone an hour ago', 'written just now', 'clock ahead', 'bad time'],
    )
  } finally {
    await cleanup()
  }
})

test('a stored message id tells when it was written', () => {
  assert.deepEqual(writtenAt('queued-1767225600000-abc'), {
    queuedAt: '2026-01-01T00:00:00.000Z',
  })
  assert.deepEqual(writtenAt('queued-first'), {})
})

test('only typed messages asking for it, with uploaded attachments, may wait in the queue', () => {
  assert.equal(queueIfBusy({ message: 'hi' }), null)
  assert.deepEqual(
    queueIfBusy({
      message: 'hi',
      queueIfBusy: true,
      attachments: [{ name: 'a.png', uploadId: 'u-1' }],
    }),
    { text: 'hi', attachments: [{ name: 'a.png', uploadId: 'u-1' }] },
  )
  assert.equal(
    queueIfBusy({
      message: 'hi',
      queueIfBusy: true,
      attachments: [{ name: 'a', data: 'AA==' }],
    }),
    null,
  )
})

test('a queue change on disk reaches every server watching the project', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ac-message-queue-events-'))
  const events: { type: string; paths?: string[] }[] = []
  // Each build (Agent Center and Agent Center Preview) runs its own watcher.
  const servers = [1, 2].map(() =>
    watchProjectFileEvents({
      root,
      broadcast: (event) => events.push(event),
      activityChanged: () => undefined,
    }),
  )
  try {
    await new Promise((resolve) => setTimeout(resolve, 300))
    await updateTargetQueue({
      root,
      target: conversation,
      change: (queue) => ({
        queue: {
          ...queue,
          messages: [newQueuedMessage({ text: 'from the phone', attachments: [] })],
        },
        result: null,
      }),
    })
    await new Promise((resolve) => setTimeout(resolve, 800))
    assert.equal(
      events.filter((event) => event.type === 'agent-conversations-changed').length,
      2,
    )
    assert.ok(
      !events.some(
        (event) =>
          event.type === 'project-files-changed' &&
          event.paths?.some((path) => path.includes('agent-runtime')),
      ),
    )
  } finally {
    servers.forEach((server) => server.close())
    await rm(root, { recursive: true, force: true })
  }
})
