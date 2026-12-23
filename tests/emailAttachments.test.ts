import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import {
  findEmailAttachment,
  parseEmailPayload,
} from '../src/modules/email/core/parseEmailPayload/parseEmailPayload'
import {
  attachmentPreviewKind,
  resolveAttachmentMimeType,
} from '../src/modules/workspace/ui/FilePreview/utils/attachmentPreviewKind/attachmentPreviewKind'

const encodeBase64Url = (value: string): string =>
  Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const payload = {
  mimeType: 'multipart/mixed',
  parts: [
    { mimeType: 'text/plain', body: { data: encodeBase64Url('Hello') } },
    {
      mimeType: 'image/png',
      filename: 'image.png',
      body: { size: 4, data: encodeBase64Url('png!') },
    },
    {
      mimeType: 'multipart/related',
      parts: [
        {
          mimeType: 'application/pdf',
          filename: 'Deposit Instructions.pdf',
          body: { size: 151_000, attachmentId: 'att-pdf' },
        },
      ],
    },
  ],
}

test('findEmailAttachment counts attachments in the order parseEmailPayload lists them', async () => {
  const parsed = await parseEmailPayload({ payload })
  assert.deepEqual(
    parsed.attachments.map((item) => item.filename),
    ['image.png', 'Deposit Instructions.pdf'],
  )
  const inline = await findEmailAttachment({ payload, index: 0 })
  assert.equal(inline.attachment?.filename, 'image.png')
  assert.equal(inline.attachment?.data?.toString('utf8'), 'png!')

  const remote = await findEmailAttachment({ payload, index: 1 })
  assert.equal(remote.attachment?.filename, 'Deposit Instructions.pdf')
  assert.equal(remote.attachment?.attachmentId, 'att-pdf')
  assert.equal(remote.attachment?.data, undefined)

  assert.deepEqual(await findEmailAttachment({ payload, index: 2 }), {})
})

test('findEmailAttachment reads bytes from raw MIME messages', async () => {
  const raw = [
    'From: a@example.com',
    'To: b@example.com',
    'Subject: Files',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="b1"',
    '',
    '--b1',
    'Content-Type: text/plain',
    '',
    'See attached',
    '--b1',
    'Content-Type: text/csv; name="rows.csv"',
    'Content-Disposition: attachment; filename="rows.csv"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('a,b\n1,2\n').toString('base64'),
    '--b1--',
    '',
  ].join('\r\n')
  const { attachment } = await findEmailAttachment({
    raw: encodeBase64Url(raw),
    index: 0,
  })
  assert.equal(attachment?.filename, 'rows.csv')
  assert.equal(attachment?.mimeType, 'text/csv')
  assert.equal(attachment?.data?.toString('utf8'), 'a,b\n1,2\n')
})

test('attachmentPreviewKind falls back to the extension for octet-stream attachments', () => {
  const kind = (filename: string, mimeType = 'application/octet-stream') =>
    attachmentPreviewKind({ filename, mimeType }).kind
  assert.equal(kind('image.png', 'image/png'), 'image')
  assert.equal(kind('Deposit Instructions.pdf'), 'pdf')
  assert.equal(kind('clip.MOV'), 'video')
  assert.equal(kind('memo.m4a'), 'audio')
  assert.equal(kind('letter.docx'), 'docx')
  assert.equal(kind('page.html', 'text/html'), 'html')
  assert.equal(kind('rows.csv'), 'text')
  assert.equal(kind('archive.zip'), 'none')
})

test('resolveAttachmentMimeType infers concrete media types from extensions when octet-stream', () => {
  const mime = (filename: string, mimeType = 'application/octet-stream') =>
    resolveAttachmentMimeType({ filename, mimeType }).mimeType
  assert.equal(mime('photo.JPG'), 'image/jpeg')
  assert.equal(mime('photo.heic', ''), 'image/heic')
  assert.equal(mime('diagram.svg'), 'image/svg+xml')
  assert.equal(mime('clip.MOV'), 'video/quicktime')
  assert.equal(mime('clip.mp4', 'binary/octet-stream'), 'video/mp4')
  assert.equal(mime('memo.m4a'), 'audio/mp4')
  assert.equal(mime('offer.pdf'), 'application/pdf')
  assert.equal(mime('photo.jpg', 'IMAGE/PNG; name="photo.jpg"'), 'image/png')
  assert.equal(mime('archive.bin'), 'application/octet-stream')
})
