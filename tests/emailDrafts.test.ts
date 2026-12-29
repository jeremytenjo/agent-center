import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  deleteEmailDraft,
  openEmailDraft,
  saveEmailDraft,
} from '../src/modules/email/core/emailDrafts/emailDrafts'
import { buildEmailQuery } from '../src/modules/email/core/emailOperations/listEmailThreads/listEmailThreads'
import { writePersonalConnections } from '../src/modules/personalConnections/core/gmailStore/gmailStore'

/** A fake `gws` that records each call and answers like the Gmail drafts API. */
const fakeGws = (log: string) => `#!/usr/bin/env node
const fs = require('node:fs')
const argv = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(argv) + '\\n')
const [, , resource, action] = argv
const b64 = (text) => Buffer.from(text).toString('base64url')
let out = {}
if (resource === 'drafts' && action === 'create') out = { id: 'draft-new' }
if (resource === 'drafts' && action === 'update') out = { id: JSON.parse(argv[5]).id }
if (resource === 'drafts' && action === 'list')
  out = { drafts: [
    { id: 'draft-other', message: { id: 'm0', threadId: 'thread-other' } },
    { id: 'draft-1', message: { id: 'm1', threadId: 'thread-1' } },
  ] }
if (resource === 'drafts' && action === 'get')
  out = { id: 'draft-1', message: { id: 'm1', threadId: 'thread-1', labelIds: ['DRAFT'],
    payload: { mimeType: 'multipart/mixed', headers: [
      { name: 'To', value: 'pat@example.com' },
      { name: 'Cc', value: 'kim@example.com' },
      { name: 'Bcc', value: 'lee@example.com' },
      { name: 'Subject', value: 'Quarterly plan' },
    ], parts: [
      { mimeType: 'text/plain', body: { data: b64('First pass.') } },
      { mimeType: 'text/plain', filename: 'notes.txt', body: { attachmentId: 'att-1', size: 5 } },
    ] } } }
if (resource === 'messages' && action === 'attachments') out = { data: b64('notes') }
process.stdout.write(JSON.stringify(out))
`

async function withGwsAccount(
  run: (root: string, calls: () => Promise<string[][]>) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), 'ac-email-drafts-'))
  try {
    const log = join(root, 'calls.log')
    const binary = join(root, 'gws')
    await writeFile(binary, fakeGws(log))
    await chmod(binary, 0o755)
    await writePersonalConnections({
      root,
      connections: {
        schemaVersion: 1,
        emailAccounts: [
          {
            id: 'work',
            label: 'Work',
            mode: 'cli',
            cli: 'gws',
            binaryPath: binary,
            connectedAt: '2026-12-29T00:00:00.000Z',
          },
        ],
      },
    })
    const calls = async () =>
      (await readFile(log, 'utf8').catch(() => ''))
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as string[])
    await run(root, calls)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('the Drafts folder lists Gmail drafts', () => {
  assert.equal(buildEmailQuery({ folder: 'drafts' }).query, 'in:drafts')
})

test('Save draft creates a Gmail draft, then updates the same one', async () => {
  await withGwsAccount(async (root, calls) => {
    const created = await saveEmailDraft({
      root,
      accountId: 'work',
      to: 'pat@example.com',
      subject: 'Plan',
      body: 'Hello',
    })
    assert.deepEqual(created, { draftId: 'draft-new' })
    const updated = await saveEmailDraft({
      root,
      accountId: 'work',
      draftId: 'draft-new',
      subject: 'Plan',
      body: 'Hello again',
    })
    assert.deepEqual(updated, { draftId: 'draft-new' })
    const [create, update] = await calls()
    assert.deepEqual(create!.slice(0, 4), ['gmail', 'users', 'drafts', 'create'])
    const raw = Buffer.from(JSON.parse(create![7]!).message.raw, 'base64url').toString()
    assert.match(raw, /^To: pat@example\.com\r\n/)
    assert.match(raw, /Subject: Plan/)
    assert.match(raw, /\r\n\r\nHello$/)
    assert.deepEqual(update!.slice(0, 4), ['gmail', 'users', 'drafts', 'update'])
    assert.equal(JSON.parse(update![5]!).id, 'draft-new')
    assert.equal(JSON.parse(update![7]!).id, 'draft-new')
  })
})

test('a draft opens by its thread with its recipients, message and attachments', async () => {
  await withGwsAccount(async (root) => {
    const draft = await openEmailDraft({ root, accountId: 'work', threadId: 'thread-1' })
    assert.deepEqual(draft, {
      draftId: 'draft-1',
      to: 'pat@example.com',
      cc: 'kim@example.com',
      bcc: 'lee@example.com',
      subject: 'Quarterly plan',
      body: 'First pass.',
      attachments: [
        {
          filename: 'notes.txt',
          mimeType: 'text/plain',
          dataBase64: Buffer.from('notes').toString('base64'),
        },
      ],
    })
    await assert.rejects(
      openEmailDraft({ root, accountId: 'work', threadId: 'thread-gone' }),
      /no longer in Gmail/,
    )
  })
})

test('deleting a draft calls Gmail with its id', async () => {
  await withGwsAccount(async (root, calls) => {
    assert.deepEqual(
      await deleteEmailDraft({ root, accountId: 'work', draftId: 'draft-1' }),
      {
        deleted: true,
      },
    )
    const [call] = await calls()
    assert.deepEqual(call!.slice(0, 4), ['gmail', 'users', 'drafts', 'delete'])
    assert.equal(JSON.parse(call![5]!).id, 'draft-1')
  })
})
