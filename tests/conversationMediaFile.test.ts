import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { conversationMediaFile } from '../src/server/api/routes/conversationRoutes/utils/conversationMediaFile/conversationMediaFile'

const withRoot = async (run: (root: string) => Promise<void>): Promise<void> => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ac-conversation-media-')))
  try {
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('serves a changed media file from the conversation worktree before the root', async () => {
  await withRoot(async (root) => {
    const worktree = join(root, '.agent-center', 'worktrees', 'conversations', 'c-1')
    await mkdir(join(worktree, 'Resources'), { recursive: true })
    await mkdir(join(root, 'Resources'), { recursive: true })
    await writeFile(join(worktree, 'Resources', 'logo.svg'), '<svg/>')
    await writeFile(join(root, 'Resources', 'logo.svg'), '<svg/>')

    const { file } = await conversationMediaFile({
      root,
      conversationId: 'c-1',
      path: 'Resources/logo.svg',
    })
    assert.deepEqual(file, {
      path: join(worktree, 'Resources', 'logo.svg'),
      contentType: 'image/svg+xml',
    })
  })
})

test('falls back to the root when the conversation has no worktree', async () => {
  await withRoot(async (root) => {
    await writeFile(join(root, 'clip.mp4'), 'video')
    const { file } = await conversationMediaFile({
      root,
      conversationId: 'c-1',
      agentWorktree: false,
      path: 'clip.mp4',
    })
    assert.deepEqual(file, { path: join(root, 'clip.mp4'), contentType: 'video/mp4' })
  })
})

test('refuses paths that are not media or leave the workspace', async () => {
  await withRoot(async (root) => {
    const outside = await realpath(await mkdtemp(join(tmpdir(), 'ac-outside-')))
    try {
      await writeFile(join(outside, 'secret.png'), 'png')
      await writeFile(join(root, 'notes.md'), 'text')
      await symlink(join(outside, 'secret.png'), join(root, 'linked.png'))
      const paths = [
        'notes.md',
        '../secret.png',
        join(outside, 'secret.png'),
        'linked.png',
      ]
      const results = await Promise.all(
        paths.map((path) => conversationMediaFile({ root, conversationId: 'c-1', path })),
      )
      assert.deepEqual(
        results.map((result) => result.file),
        [null, null, null, null],
      )
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })
})
