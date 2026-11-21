import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

const exec = promisify(execFile)

import {
  commitSourceControl,
  discardSourceControlChanges,
  getSourceControlStatus,
  listSourceControlBranches,
  pushSourceControl,
  readSourceControlDiff,
  switchSourceControlBranch,
} from '../src/core/sourceControl/sourceControl'

import { createTempRepository } from './helpers/fixtures'

test('inspects, diffs, commits, branches, pushes, and discards working-tree changes', async () => {
  const fixture = await createTempRepository()
  try {
    await exec('git', ['init'], { cwd: fixture.root })
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: fixture.root })
    await exec('git', ['config', 'user.name', 'Test user'], { cwd: fixture.root })
    await exec('git', ['add', '-A'], { cwd: fixture.root })
    await exec('git', ['commit', '-m', 'test: initialize repository'], {
      cwd: fixture.root,
    })
    const file = join(fixture.root, 'source-control-test.txt')
    await writeFile(file, 'hello from source control\n')
    const status = await getSourceControlStatus({ root: fixture.root })
    assert.equal(status.isRepo, true)
    assert.equal(status.changedFiles, 1)
    assert.equal(status.files[0]?.path, 'source-control-test.txt')
    assert.equal(status.files[0]?.untracked, true)
    const diff = await readSourceControlDiff({
      root: fixture.root,
      path: 'source-control-test.txt',
    })
    assert.match(diff.diff, /hello from source control/)
    const committed = await commitSourceControl({
      root: fixture.root,
      message: 'test: add source control file',
    })
    assert.equal(committed.changedFiles, 0)
    const branches = await listSourceControlBranches({ root: fixture.root })
    assert.ok(branches.current)
    assert.ok(branches.branches.includes(branches.current))
    const created = await switchSourceControlBranch({
      root: fixture.root,
      name: 'source-control-test-branch',
      create: true,
    })
    assert.equal(created.branch, 'source-control-test-branch')
    await switchSourceControlBranch({ root: fixture.root, name: branches.current })
    await writeFile(join(fixture.root, 'source-control-untracked.txt'), 'discard me\n')
    const discarded = await discardSourceControlChanges({ root: fixture.root })
    assert.equal(discarded.changedFiles, 0)
    await assert.rejects(pushSourceControl({ root: fixture.root }), /upstream/i)
  } finally {
    await fixture.cleanup()
  }
})

test('reports binary and truncated diffs without presenting them as complete text', async () => {
  const fixture = await createTempRepository()
  try {
    await exec('git', ['init'], { cwd: fixture.root })
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: fixture.root })
    await exec('git', ['config', 'user.name', 'Test user'], { cwd: fixture.root })
    await exec('git', ['add', '-A'], { cwd: fixture.root })
    await exec('git', ['commit', '-m', 'initialize'], { cwd: fixture.root })
    await writeFile(join(fixture.root, 'binary.dat'), Buffer.from([0, 1, 2, 3]))
    await writeFile(join(fixture.root, 'large.txt'), 'long line of text\n'.repeat(40000))
    const binary = await readSourceControlDiff({ root: fixture.root, path: 'binary.dat' })
    const large = await readSourceControlDiff({ root: fixture.root, path: 'large.txt' })
    assert.equal(binary.binary, true)
    assert.equal(binary.truncated, false)
    assert.equal(large.binary, false)
    assert.equal(large.truncated, true)
    assert.equal(large.diff.length, 500000)
  } finally {
    await fixture.cleanup()
  }
})
