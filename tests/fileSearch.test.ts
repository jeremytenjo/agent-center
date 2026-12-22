import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { searchProjectFiles } from '../src/core/repositories/searchProjectFiles/searchProjectFiles'
import { rankFileSearch } from '../src/modules/workspace/ui/FileSearch/rankFileSearch'

test('file search indexes nested project files without dependencies or symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'file-search-'))
  try {
    await mkdir(join(root, 'src'))
    await mkdir(join(root, 'node_modules'))
    await mkdir(join(root, '.git'))
    await writeFile(join(root, 'src', 'WorkspaceDock.tsx'), '')
    await writeFile(join(root, 'node_modules', 'dependency.js'), '')
    await writeFile(join(root, '.git', 'config'), '')
    await symlink('/tmp', join(root, 'outside'))
    assert.deepEqual(await searchProjectFiles({ root }), {
      files: ['src/WorkspaceDock.tsx'],
      truncated: false,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('file search matches filenames and paths, including fuzzy input', () => {
  const files = ['src/WorkspaceDock.tsx', 'src/WorkspacePage.tsx', 'tests/dock.test.ts']
  assert.deepEqual(rankFileSearch({ files, query: 'wdoc' }).files, [
    'src/WorkspaceDock.tsx',
  ])
  assert.deepEqual(rankFileSearch({ files, query: 'dock' }).files, [
    'tests/dock.test.ts',
    'src/WorkspaceDock.tsx',
  ])
  assert.deepEqual(rankFileSearch({ files, query: 'tests/' }).files, [
    'tests/dock.test.ts',
  ])
  assert.deepEqual(rankFileSearch({ files, query: 'no-match' }).files, [])
})

test('ranks filenames with omitted separators ahead of path matches', () => {
  const files = [
    ...Array.from(
      { length: 60 },
      (_, index) => `.agent-center/worktrees/agentcenter/config/component-${index}.ts`,
    ),
    'integrations/agent-center/agent-center.config.ts',
  ]
  assert.equal(
    rankFileSearch({ files, query: 'agentcenterconfig' }).files[0],
    'integrations/agent-center/agent-center.config.ts',
  )
  assert.equal(
    rankFileSearch({ files, query: 'agent-center.config' }).files[0],
    'integrations/agent-center/agent-center.config.ts',
  )
})
