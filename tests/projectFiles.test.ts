import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import {
  listProjectFiles,
  readProjectFile,
  saveProjectFile,
} from '../src/core/repositories/projectFiles/projectFiles'

const exec = promisify(execFile)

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
    assert.equal(
      list.entries.every((entry) => entry.ignored === false),
      true,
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

test('marks gitignored entries without hiding them', async () => {
  const root = await mkdtemp(join(tmpdir(), 'project-files-ignored-'))
  try {
    await exec('git', ['init'], { cwd: root })
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: root })
    await exec('git', ['config', 'user.name', 'Test user'], { cwd: root })
    await writeFile(join(root, '.gitignore'), 'ignored.txt\nbuild/\n*.log\n')
    await writeFile(join(root, 'tracked.txt'), 'tracked\n')
    await writeFile(join(root, 'tracked.log'), 'forced\n')
    await exec('git', ['add', '-f', '.gitignore', 'tracked.log', 'tracked.txt'], {
      cwd: root,
    })
    await exec('git', ['commit', '-m', 'initialize'], { cwd: root })
    await writeFile(join(root, 'ignored.txt'), 'ignored\n')
    await mkdir(join(root, 'build'))
    await writeFile(join(root, 'build', 'bundle.js'), 'ignored\n')
    await writeFile(join(root, 'other.log'), 'ignored\n')
    const list = await listProjectFiles({ root, path: '', includeIgnored: true })
    const entries = Object.fromEntries(list.entries.map((entry) => [entry.name, entry]))
    assert.equal(entries['tracked.txt']?.ignored, false)
    assert.equal(entries['tracked.log']?.ignored, false)
    assert.equal(entries['ignored.txt']?.ignored, true)
    assert.equal(entries['build']?.ignored, true)
    assert.equal(entries['other.log']?.ignored, true)
    const nested = await listProjectFiles({
      root,
      path: 'build',
      includeIgnored: true,
    })
    assert.equal(
      nested.entries.find((entry) => entry.name === 'bundle.js')?.ignored,
      true,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
