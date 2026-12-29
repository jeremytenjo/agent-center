import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { join } from 'node:path'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import {
  actOnOutbox,
  listOutbox,
  submitEmail,
} from '../src/modules/email/core/emailOutbox/emailOutbox'
import {
  updateEmailSettings,
  getEmailSettings,
} from '../src/modules/email/core/emailSettings/emailSettings'
import type { OutboxDraft } from '../src/schemas/email.schema'
import { createTempRepository } from './helpers/fixtures'

const draft: OutboxDraft = {
  kind: 'message',
  input: {
    accountId: 'work',
    to: 'to@example.com',
    cc: 'cc@example.com',
    bcc: 'bcc@example.com',
    subject: 'Launch',
    body: 'Body',
    attachments: [{ filename: 'hello.txt', mimeType: 'text/plain', dataBase64: 'SGk=' }],
  },
}
const reply: OutboxDraft = {
  kind: 'reply',
  threadId: 'thread-1',
  input: {
    accountId: 'work',
    body: 'Reply',
    replyAll: true,
    reviewedTarget: { messageId: 'latest', to: 'to@example.com', cc: 'cc@example.com' },
  },
}

test('Undo preserves a complete draft and other messages can be sent independently', async (t) => {
  const fixture = await createTempRepository()
  t.after(fixture.cleanup)
  const delivered: OutboxDraft[] = []
  const context = {
    root: fixture.root,
    changed: () => {},
    deliver: async (message: OutboxDraft) => delivered.push(message),
  }
  const { queued } = await submitEmail({ ...context, draft })
  const second = await submitEmail({ ...context, draft: reply })
  assert.equal(queued.seconds, 10)
  assert.equal((await listOutbox(context)).items.length, 2)
  assert.deepEqual(
    (await actOnOutbox({ ...context, id: queued.id, action: 'undo' })).draft,
    draft,
  )
  await assert.rejects(actOnOutbox({ ...context, id: queued.id, action: 'send' }))
  await actOnOutbox({ ...context, id: second.queued.id, action: 'send' })
  assert.deepEqual(delivered, [reply])
  await actOnOutbox({ ...context, id: queued.id, action: 'discard' })
  assert.deepEqual(
    (await listOutbox(context)).items.map((item) => item.status),
    ['sent'],
  )
})

test('competing outbox operations claim a message exactly once', async (t) => {
  const fixture = await createTempRepository()
  t.after(fixture.cleanup)
  let count = 0
  const context = { root: fixture.root, changed: () => {}, deliver: async () => count++ }
  const { queued } = await submitEmail({ ...context, draft })
  const results = await Promise.allSettled(
    (['send', 'undo', 'send'] as const).map((action) =>
      actOnOutbox({ ...context, id: queued.id, action }),
    ),
  )
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(count, results[1]?.status === 'fulfilled' ? 0 : 1)
})

test('Off delivers automatically and uncertain delivery never automatically retries', async (t) => {
  const fixture = await createTempRepository()
  t.after(fixture.cleanup)
  const root = fixture.root
  assert.equal((await getEmailSettings({ root })).undoSendSeconds, 10)
  await updateEmailSettings({ root, input: { undoSendSeconds: 0 } })
  let changed!: () => void
  const done = new Promise<void>((resolve) => {
    changed = resolve
  })
  const context = {
    root,
    changed,
    deliver: async () => {
      throw new Error('Lost connection')
    },
  }
  const { queued } = await submitEmail({ ...context, draft: reply })
  assert.equal(queued.seconds, 0)
  await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 1000))])
  assert.equal((await listOutbox(context)).items[0]?.status, 'uncertain')
  assert.deepEqual(
    (await actOnOutbox({ ...context, id: queued.id, action: 'open' })).draft,
    reply,
  )
  await assert.rejects(actOnOutbox({ ...context, id: queued.id, action: 'send' }))
})

test('restart holds overdue and interrupted messages for review and resumes future timers', async (t) => {
  const fixture = await createTempRepository()
  t.after(fixture.cleanup)
  const root = fixture.root
  const folder = join(projectDataDirectory({ root, legacy: false }), 'email-outbox')
  const context = {
    root,
    changed: () => {},
    deliver: async () => assert.fail('unexpected send'),
  }
  const make = async (status: string, due: number) => {
    const id = randomUUID()
    const directory = join(folder, id)
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, status),
      JSON.stringify({ owner: 2147483647, seconds: 10, due, label: 'Launch' }),
    )
    await writeFile(join(directory, 'message.json'), JSON.stringify(draft))
    return id
  }
  await make('pending', 1)
  await make('sending-2147483647', 2)
  const future = await make('pending', Date.now() + 10000)
  assert.deepEqual(
    (await listOutbox(context)).items.map((item) => item.status),
    ['overdue', 'uncertain', 'pending'],
  )
  await actOnOutbox({ ...context, id: future, action: 'undo' })
  assert.equal(
    JSON.parse(await readFile(join(folder, future, 'draft'), 'utf8')).label,
    'Launch',
  )
})

test('the selected delay expires automatically and a canceled message stays canceled', async (t) => {
  const fixture = await createTempRepository()
  t.after(fixture.cleanup)
  const root = fixture.root
  await updateEmailSettings({ root, input: { undoSendSeconds: 5 } })
  const delivered: OutboxDraft[] = []
  let finished!: () => void
  const completion = new Promise<void>((resolve) => {
    finished = resolve
  })
  const context = {
    root,
    changed: finished,
    deliver: async (message: OutboxDraft) => delivered.push(message),
  }
  const canceled = await submitEmail({ ...context, draft })
  await actOnOutbox({ ...context, id: canceled.queued.id, action: 'undo' })
  const { queued } = await submitEmail({ ...context, draft: reply })
  assert.equal(queued.seconds, 5)
  assert.deepEqual(delivered, [])
  await Promise.race([completion, new Promise((resolve) => setTimeout(resolve, 8000))])
  assert.deepEqual(delivered, [reply])
  assert.equal(
    (await listOutbox(context)).items.find((item) => item.id === queued.id)?.status,
    'sent',
  )
})
