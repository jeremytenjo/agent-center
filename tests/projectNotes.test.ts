import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  PROJECT_NOTES_MAX_BYTES,
  readProjectNotes,
  writeProjectNotes,
} from '../src/core/repositories/projectNotes/projectNotes'

import { writeProjectConfig } from './helpers/fixtures'

const createRoot = async (): Promise<string> =>
  mkdtemp(join(tmpdir(), 'agent-center-notes-'))

test('notes default to an empty file at the root when there is no config', async () => {
  const root = await createRoot()
  try {
    const read = await readProjectNotes({ root })
    assert.deepEqual(read.notes, { file: 'agent-center.notes.md', content: '' })
    await writeProjectNotes({ root, content: '# Todo\n' })
    assert.equal(await readFile(join(root, 'agent-center.notes.md'), 'utf8'), '# Todo\n')
    assert.equal((await readProjectNotes({ root })).notes.content, '# Todo\n')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('notes live next to a nested agent-center.config.ts', async () => {
  const root = await createRoot()
  try {
    const nested = join(root, 'tools', 'agent-center')
    await mkdir(nested, { recursive: true })
    await writeProjectConfig({ root: nested, source: 'export default {}\n' })
    const written = await writeProjectNotes({ root, content: 'nested' })
    assert.equal(written.notes.file, 'tools/agent-center/agent-center.notes.md')
    assert.equal(await readFile(join(nested, 'agent-center.notes.md'), 'utf8'), 'nested')
    assert.deepEqual((await readdir(nested)).sort(), [
      'agent-center.config.ts',
      'agent-center.notes.md',
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('notes over the size limit are rejected without writing', async () => {
  const root = await createRoot()
  try {
    await assert.rejects(
      writeProjectNotes({ root, content: 'x'.repeat(PROJECT_NOTES_MAX_BYTES + 1) }),
      /1 MiB/,
    )
    assert.deepEqual(await readdir(root), [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
