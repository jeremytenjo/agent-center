import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'

import {
  moveStagedAttachment,
  stageUploadedAttachment,
  stagedAttachmentsDirectory,
} from '../src/server/agents/attachments/attachments'
import { writeMessageAttachments } from '../src/server/agents/agentRunner/agentRunnerContext/utils/agentRunnerFiles/agentRunnerFiles'

test('stageUploadedAttachment streams binary bytes to disk and moves atomically', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ac-stream-upload-'))
  try {
    const payload = Buffer.from('raw-binary-video-bytes-0123456789')
    const staged = await stageUploadedAttachment({
      root,
      name: 'clip.mp4',
      stream: Readable.from([payload.subarray(0, 10), payload.subarray(10)]),
    })
    assert.equal(staged.name, 'clip.mp4')
    assert.match(staged.uploadId, /^[a-f0-9-]{36}$/)

    const stagedPath = join(stagedAttachmentsDirectory({ root }), staged.uploadId)
    assert.equal(existsSync(stagedPath), true)
    assert.deepEqual(await readFile(stagedPath), payload)

    const destination = join(root, 'moved-clip.mp4')
    await moveStagedAttachment({ root, uploadId: staged.uploadId, destination })
    assert.equal(existsSync(stagedPath), false)
    assert.deepEqual(await readFile(destination), payload)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('stageUploadedAttachment rejects invalid names and cleans up failed streams', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ac-stream-upload-err-'))
  try {
    await assert.rejects(
      stageUploadedAttachment({
        root,
        name: 'bad\nname.mp4',
        stream: Readable.from([Buffer.from('data')]),
      }),
      /Invalid attachment/,
    )

    const failingStream = new Readable({
      read() {
        this.destroy(new Error('stream aborted'))
      },
    })
    await assert.rejects(
      stageUploadedAttachment({
        root,
        name: 'broken.mp4',
        stream: failingStream,
      }),
      /stream aborted/,
    )

    await assert.rejects(
      moveStagedAttachment({
        root,
        uploadId: '../escape',
        destination: join(root, 'out'),
      }),
      /Invalid attachment/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writeMessageAttachments accepts staged uploads alongside inline attachments', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ac-feature-upload-'))
  try {
    const videoBytes = Buffer.from('fake-mp4-content')
    const staged = await stageUploadedAttachment({
      root,
      name: 'demo.mp4',
      stream: Readable.from([videoBytes]),
    })
    const result = await writeMessageAttachments({
      root,
      featureId: 'feat-1',
      attachments: [
        { name: staged.name, uploadId: staged.uploadId },
        { name: 'note.txt', data: Buffer.from('hello').toString('base64') },
      ],
    })
    const lines = result.text.split('\n')
    assert.equal(lines.length, 2)
    assert.ok(lines[0]!.startsWith('Attached file demo.mp4: '))
    assert.ok(lines[1]!.startsWith('Attached file note.txt: '))

    const videoPath = lines[0]!.slice('Attached file demo.mp4: '.length)
    const notePath = lines[1]!.slice('Attached file note.txt: '.length)
    assert.deepEqual(await readFile(videoPath), videoBytes)
    assert.equal(await readFile(notePath, 'utf8'), 'hello')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
