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
  readSourceControlMedia,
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
    const originalImage = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01,
    ])
    const changedImage = Buffer.from([...originalImage, 0x02])
    await writeFile(join(fixture.root, 'image.png'), originalImage)
    await exec('git', ['add', 'image.png'], { cwd: fixture.root })
    await exec('git', ['commit', '-m', 'add image'], { cwd: fixture.root })
    await writeFile(join(fixture.root, 'image.png'), changedImage)
    await writeFile(join(fixture.root, 'untracked-image.png'), changedImage)
    await writeFile(join(fixture.root, 'binary.dat'), Buffer.from([0, 1, 2, 3]))
    await writeFile(join(fixture.root, 'large.txt'), 'long line of text\n'.repeat(40000))
    const binary = await readSourceControlDiff({ root: fixture.root, path: 'binary.dat' })
    const large = await readSourceControlDiff({ root: fixture.root, path: 'large.txt' })
    assert.equal(binary.binary, true)
    assert.equal(binary.truncated, false)
    assert.equal(binary.media, null)
    assert.equal(large.binary, false)
    assert.equal(large.truncated, true)
    assert.equal(large.media, null)
    assert.equal(large.diff.length, 500000)

    const image = await readSourceControlDiff({
      root: fixture.root,
      path: 'image.png',
    })
    assert.equal(image.binary, true)
    assert.deepEqual(image.media, { kind: 'image', contentType: 'image/png' })
    assert.equal(image.workingAvailable, true)
    assert.equal(image.headAvailable, true)
    const workingImage = await readSourceControlMedia({
      root: fixture.root,
      path: 'image.png',
      side: 'working',
    })
    assert.equal(workingImage.contentType, 'image/png')
    assert.deepEqual(workingImage.content, changedImage)
    const headImage = await readSourceControlMedia({
      root: fixture.root,
      path: 'image.png',
      side: 'head',
    })
    assert.deepEqual(headImage.content, originalImage)

    const addedImage = await readSourceControlDiff({
      root: fixture.root,
      path: 'untracked-image.png',
    })
    assert.equal(addedImage.workingAvailable, true)
    assert.equal(addedImage.headAvailable, false)
    await assert.rejects(
      readSourceControlMedia({
        root: fixture.root,
        path: 'untracked-image.png',
        side: 'head',
      }),
      /previous version/,
    )
    await assert.rejects(
      readSourceControlMedia({
        root: fixture.root,
        path: 'binary.dat',
        side: 'working',
      }),
      /previewable media type/,
    )
    await assert.rejects(
      readSourceControlMedia({
        root: fixture.root,
        path: '../image.png',
        side: 'working',
      }),
      /not in the current working-tree changes/,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('links the current branch through its configured remote', async () => {
  const fixture = await createTempRepository()
  try {
    await exec('git', ['init'], { cwd: fixture.root })
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: fixture.root })
    await exec('git', ['config', 'user.name', 'Test user'], { cwd: fixture.root })
    await exec('git', ['add', '-A'], { cwd: fixture.root })
    await exec('git', ['commit', '-m', 'test: initialize repository'], {
      cwd: fixture.root,
    })
    await exec(
      'git',
      ['remote', 'add', 'origin', 'https://token:secret@github.com/acme/widgets.git'],
      { cwd: fixture.root },
    )
    const status = await getSourceControlStatus({ root: fixture.root })
    assert.equal(status.remoteLink?.remote, 'origin')
    assert.equal(status.remoteLink?.host, 'github')
    assert.equal(status.remoteLink?.repositoryUrl, 'https://github.com/acme/widgets')
    assert.equal(
      status.remoteLink?.branchUrl,
      `https://github.com/acme/widgets/tree/${status.branch}`,
    )
    assert.doesNotMatch(status.remoteLink?.branchUrl ?? '', /token|secret/)

    await exec(
      'git',
      ['remote', 'add', 'upstream', 'https://gitlab.com/acme/platform.git'],
      { cwd: fixture.root },
    )
    await exec('git', ['config', `branch.${status.branch}.remote`, 'upstream'], {
      cwd: fixture.root,
    })
    const configured = await getSourceControlStatus({ root: fixture.root })
    assert.equal(configured.remoteLink?.remote, 'upstream')
    assert.equal(configured.remoteLink?.host, 'gitlab')
    assert.equal(
      configured.remoteLink?.branchUrl,
      `https://gitlab.com/acme/platform/-/tree/${status.branch}`,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('omits the repository link when no host remote is configured', async () => {
  const fixture = await createTempRepository()
  try {
    await exec('git', ['init'], { cwd: fixture.root })
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: fixture.root })
    await exec('git', ['config', 'user.name', 'Test user'], { cwd: fixture.root })
    await exec('git', ['add', '-A'], { cwd: fixture.root })
    await exec('git', ['commit', '-m', 'test: initialize repository'], {
      cwd: fixture.root,
    })
    const status = await getSourceControlStatus({ root: fixture.root })
    assert.equal(status.remoteLink, null)
  } finally {
    await fixture.cleanup()
  }
})

test('links the tracked remote branch instead of the local branch name', async () => {
  const fixture = await createTempRepository()
  try {
    await exec('git', ['init'], { cwd: fixture.root })
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: fixture.root })
    await exec('git', ['config', 'user.name', 'Test user'], { cwd: fixture.root })
    await exec('git', ['add', '-A'], { cwd: fixture.root })
    await exec('git', ['commit', '-m', 'test: initialize repository'], {
      cwd: fixture.root,
    })
    await exec(
      'git',
      ['remote', 'add', 'origin', 'https://github.com/acme/widgets.git'],
      { cwd: fixture.root },
    )
    const head = await exec('git', ['rev-parse', 'HEAD'], { cwd: fixture.root })
    await exec('git', ['update-ref', 'refs/remotes/origin/hotfix', head.stdout.trim()], {
      cwd: fixture.root,
    })
    const local = await exec('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: fixture.root,
    })
    const branch = local.stdout.trim()
    await exec('git', ['config', `branch.${branch}.remote`, 'origin'], {
      cwd: fixture.root,
    })
    await exec('git', ['config', `branch.${branch}.merge`, 'refs/heads/hotfix'], {
      cwd: fixture.root,
    })
    const status = await getSourceControlStatus({ root: fixture.root })
    assert.equal(status.upstream, 'origin/hotfix')
    assert.equal(status.remoteLink?.branch, 'hotfix')
    assert.equal(
      status.remoteLink?.branchUrl,
      'https://github.com/acme/widgets/tree/hotfix',
    )
  } finally {
    await fixture.cleanup()
  }
})
