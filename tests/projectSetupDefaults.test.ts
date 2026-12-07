import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ensureDefaultProjectConfig } from '../src/core/repositories/projectConfig/ensureDefaultProjectConfig'
import { readProjectConfig } from '../src/core/repositories/projectConfig/projectConfig'
import { initializeGitRepository } from '../src/core/sourceControl/initializeGitRepository'
import { readGitCheckout } from '../src/core/sourceControl/sourceControl'

const folder = (): Promise<string> => mkdtemp(join(tmpdir(), 'agent-center-setup-'))

test('a project without a config gets the default one at its root, once', async () => {
  const root = await folder()
  try {
    const first = await ensureDefaultProjectConfig({ root })
    assert.deepEqual(first, { created: true, file: 'agent-center.config.ts' })
    const text = await readFile(join(root, 'agent-center.config.ts'), 'utf8')
    assert.match(text, /defineAgentCenterConfig/)
    assert.match(text, /@agent-center\/schemas\/define/)
    const loaded = await readProjectConfig({ root, refresh: true })
    assert.equal(loaded.source, 'config')
    assert.deepEqual(loaded.diagnostics, [])
    assert.equal(loaded.config.features?.path, 'features')
    const again = await ensureDefaultProjectConfig({ root })
    assert.deepEqual(again, { created: false, file: 'agent-center.config.ts' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('an existing config is never replaced, even an invalid one', async () => {
  const root = await folder()
  try {
    await mkdir(join(root, 'tools'))
    const own = join(root, 'tools', 'agent-center.config.ts')
    const broken = 'export default 42\n'
    await writeFile(own, broken)
    const result = await ensureDefaultProjectConfig({ root })
    assert.equal(result.created, false)
    assert.equal(await readFile(own, 'utf8'), broken)
    assert.equal(existsSync(join(root, 'agent-center.config.ts')), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('Git is initialized only where there is no repository, and nothing is committed', async () => {
  const root = await folder()
  try {
    await writeFile(join(root, '.env'), 'SECRET=1\n')
    assert.equal((await readGitCheckout({ root })).isRepo, false)
    assert.deepEqual(await initializeGitRepository({ root }), { initialized: true })
    assert.equal((await readGitCheckout({ root })).isRepo, true)
    assert.equal(existsSync(join(root, '.git', 'index')), false)
    assert.deepEqual(await initializeGitRepository({ root }), { initialized: false })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
