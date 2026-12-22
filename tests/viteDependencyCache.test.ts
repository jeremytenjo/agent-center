import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { loadConfigFromFile } from 'vite'

test('project servers isolate optimized dependencies and prebundle shared entry points', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ac-vite-cache-'))
  const previous = process.env.AC_ROOT
  t.after(async () => {
    if (previous === undefined) delete process.env.AC_ROOT
    else process.env.AC_ROOT = previous
    await rm(directory, { recursive: true, force: true })
  })
  const load = async (root: string) => {
    process.env.AC_ROOT = root
    const loaded = await loadConfigFromFile(
      { command: 'serve', mode: 'development' },
      resolve('vite.config.ts'),
    )
    assert.ok(loaded)
    return loaded.config
  }
  const first = await load(directory)
  const second = await load(process.cwd())
  assert.notEqual(first.cacheDir, second.cacheDir)
  assert.equal((await load(directory)).cacheDir, first.cacheDir)
  assert.deepEqual(first.optimizeDeps?.include, [
    'swr',
    'swr/infinite',
    'swr/subscription',
    '@dnd-kit/react',
    '@dnd-kit/react/sortable',
    '@dnd-kit/dom',
    '@dnd-kit/helpers',
    '@dnd-kit/collision',
  ])
})
