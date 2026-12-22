import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { convertImageToJpeg } from '../src/server/attachments/convertImageToJpeg/convertImageToJpeg'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test(
  'convertImageToJpeg turns a HEIC image into a JPEG',
  { skip: process.platform !== 'darwin' },
  async () => {
    const work = mkdtempSync(join(tmpdir(), 'convert-image-test-'))
    try {
      writeFileSync(join(work, 'in.png'), png)
      execFileSync(
        '/usr/bin/sips',
        ['-s', 'format', 'heic', join(work, 'in.png'), '--out', join(work, 'in.heic')],
        { stdio: 'ignore' },
      )
      const jpeg = await convertImageToJpeg({ data: readFileSync(join(work, 'in.heic')) })
      assert.deepEqual([...jpeg.subarray(0, 3)], [0xff, 0xd8, 0xff])
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  },
)

test(
  'convertImageToJpeg rejects bytes that are not an image',
  { skip: process.platform !== 'darwin' },
  async () => {
    await assert.rejects(convertImageToJpeg({ data: Buffer.from('not an image') }))
  },
)
