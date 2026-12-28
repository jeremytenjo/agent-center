import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import {
  refreshPreviewSources,
  watchPreviewSources,
} from '../desktop/previewSources/previewSources'
import { runGitOrThrow } from '../src/core/git/runGit/runGit'

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'preview-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const destination = join(root, 'preview')
  const path = join(projectDataDirectory({ root }), 'worktrees/conversations/a')
  const git = (...args: string[]) => runGitOrThrow({ root, args, isolateEnv: true })
  await git('init', '-b', 'main')
  await git('config', 'user.name', 'Test')
  await git('config', 'user.email', 'test@example.com')
  await mkdir(join(root, 'src'))
  await writeFile(join(root, 'src/app.ts'), 'original\n')
  await writeFile(join(root, 'src/remove.ts'), 'removed\n')
  await git('add', 'src')
  await git('commit', '-m', 'base')
  await git('worktree', 'add', '-b', 'ac/conversations/a', path)
  return { root, path, destination, git }
}

test('Preview combines agent commits, live edits and new files without editing the checkout', async (t) => {
  const { root, path, destination, git } = await fixture(t)
  await writeFile(join(path, 'src/app.ts'), 'committed\n')
  await git('-C', path, 'commit', '-am', 'agent')
  await rm(join(path, 'src/remove.ts'))
  await writeFile(join(path, 'src/new.ts'), 'new')
  await writeFile(join(root, 'src/local.ts'), 'local')
  const first = await refreshPreviewSources({ root, destination })
  assert.deepEqual(first.skipped, [])
  const read = (name: string) => readFile(join(destination, 'src', name), 'utf8')
  assert.equal(await read('app.ts'), 'committed\n')
  assert.equal(await read('local.ts'), 'local')
  assert.equal(await read('new.ts'), 'new')
  assert.equal(existsSync(join(destination, 'src/remove.ts')), false)
  assert.equal(await readFile(join(root, 'src/app.ts'), 'utf8'), 'original\n')
  assert.equal(await git('branch', '--show-current'), 'main')
  await writeFile(join(path, 'src/app.ts'), 'live\n')
  await rm(join(path, 'src/new.ts'))
  await refreshPreviewSources({ root, destination, previous: first.contents })
  assert.equal(await read('app.ts'), 'live\n')
  assert.equal(existsSync(join(destination, 'src/new.ts')), false)
})

test('Preview skips a conflicting worktree as a unit and excludes migrations', async (t) => {
  const { root, path, destination } = await fixture(t)
  await writeFile(join(path, 'src/app.ts'), 'agent\n')
  await writeFile(join(root, 'src/app.ts'), 'checkout\n')
  await writeFile(join(path, 'src/new.ts'), 'new')
  const first = await refreshPreviewSources({ root, destination })
  // Git reports the worktree by its real path.
  assert.deepEqual(first.skipped, [await realpath(path)])
  assert.equal(await readFile(join(destination, 'src/app.ts'), 'utf8'), 'checkout\n')
  assert.equal(existsSync(join(destination, 'src/new.ts')), false)
  await writeFile(join(root, 'src/app.ts'), 'original\n')
  await writeFile(join(path, 'src/exampleDatabaseSchema.ts'), 'migration')
  assert.deepEqual((await refreshPreviewSources({ root, destination })).skipped, [
    await realpath(path),
  ])
})

test('running Preview picks up worktree edits and removal', async (t) => {
  const { root, path, git } = await fixture(t)
  const preview = await watchPreviewSources({ root })
  try {
    const file = join(preview.destination, 'src/app.ts')
    const waitFor = async (expected: string) => {
      const deadline = Date.now() + 15000
      while (Date.now() < deadline) {
        if ((await readFile(file, 'utf8')) === expected) return
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      assert.equal(await readFile(file, 'utf8'), expected)
    }
    await writeFile(join(path, 'src/app.ts'), 'updated\n')
    await waitFor('updated\n')
    await git('-C', path, 'commit', '-am', 'agent')
    await git('worktree', 'remove', path)
    await waitFor('original\n')
  } finally {
    await preview.close()
  }
  assert.equal(existsSync(preview.destination), false)
})

test('Preview reconciles formatting already applied on main with agent edits', async (t) => {
  const { root, path, git, destination } = await fixture(t)
  await writeFile(join(root, 'src/app.ts'), 'formatted\n')
  await git('commit', '-am', 'format')
  await writeFile(join(path, 'src/app.ts'), 'formatted\n')
  await writeFile(join(path, 'src/remove.ts'), 'edited\n')
  const result = await refreshPreviewSources({ root, destination })
  assert.deepEqual(result.skipped, [])
  assert.equal(await readFile(join(destination, 'src/remove.ts'), 'utf8'), 'edited\n')
})
