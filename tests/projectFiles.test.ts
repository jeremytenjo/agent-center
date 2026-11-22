import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  listProjectFiles,
  readProjectFile,
  saveProjectFile,
} from '../src/core/repositories/projectFiles/projectFiles'

test('project files list directories, edit text, and reject stale saves and escapes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'project-files-'))
  const outside = await mkdtemp(join(tmpdir(), 'project-outside-'))
  try {
    await mkdir(join(root, 'src'))
    await mkdir(join(root, '.git'))
    await writeFile(join(root, 'src', 'file.ts'), 'const x = 1\n')
    await writeFile(join(root, 'binary'), Buffer.from([0, 1]))
    await writeFile(join(outside, 'secret'), 'outside')
    await symlink(outside, join(root, 'link'))
    const list = await listProjectFiles({ root, path: '' })
    assert.deepEqual(
      list.entries.map((entry) => entry.name),
      ['src', 'binary'],
    )
    const file = await readProjectFile({ root, path: 'src/file.ts' })
    assert.equal(file.text, 'const x = 1\n')
    await saveProjectFile({
      root,
      path: 'src/file.ts',
      text: 'changed',
      version: file.version,
    })
    await assert.rejects(
      saveProjectFile({
        root,
        path: 'src/file.ts',
        text: 'stale',
        version: file.version,
      }),
      /changed on disk/,
    )
    assert.equal(await readFile(join(root, 'src', 'file.ts'), 'utf8'), 'changed')
    await assert.rejects(readProjectFile({ root, path: '../secret' }))
    await assert.rejects(readProjectFile({ root, path: 'link/secret' }))
    await assert.rejects(readProjectFile({ root, path: 'binary' }), /Binary/)
    await assert.rejects(listProjectFiles({ root, path: '.git' }))
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})
