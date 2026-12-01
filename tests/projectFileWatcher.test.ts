import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createProjectFileWatcher } from '../src/server/projectFileWatcher/projectFileWatcher'

test('reports project files changed outside the app, merged, skipping internal folders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'project-file-watcher-'))
  await Promise.all(
    [
      'src',
      'node_modules/pkg',
      '.git',
      '.agent-center/state',
      '.agent-center/worktrees/f/a',
    ].map((folder) => mkdir(join(root, folder), { recursive: true })),
  )
  await writeFile(join(root, 'src', 'existing.ts'), 'a\n')
  const batches: { paths: string[]; structural: boolean }[] = []
  // Let the folder setup settle before watching.
  await new Promise((resolve) => setTimeout(resolve, 200))
  const watcher = createProjectFileWatcher({
    root,
    onChange: (change) => batches.push(change),
    settleMs: 50,
  })
  try {
    await new Promise((resolve) => setTimeout(resolve, 100))
    await writeFile(join(root, 'src', 'created.ts'), 'x\n')
    await writeFile(join(root, 'node_modules', 'pkg', 'index.js'), 'x\n')
    await writeFile(join(root, '.git', 'index'), 'x\n')
    await writeFile(join(root, '.agent-center', 'state', 'state.json'), '{}\n')
    await writeFile(join(root, '.agent-center', 'worktrees', 'f', 'a', 'agent.ts'), 'x\n')
    await new Promise((resolve) => setTimeout(resolve, 500))
    const paths = new Set(batches.flatMap((batch) => batch.paths))
    assert.ok(paths.has('src/created.ts'))
    assert.ok(paths.has('.agent-center/worktrees/f/a/agent.ts'))
    assert.ok(![...paths].some((path) => path.startsWith('node_modules/')))
    assert.ok(![...paths].some((path) => path.startsWith('.git/')))
    assert.ok(!paths.has('.agent-center/state/state.json'))
    assert.ok(batches.some((batch) => batch.structural))
    // A burst of writes arrives as one batch, not one event per write.
    assert.ok(batches.length <= 2, `got ${batches.length} batches`)
  } finally {
    watcher.close()
    await rm(root, { recursive: true, force: true })
  }
})
