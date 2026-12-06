import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  findAgentCenterRepository,
  isAgentCenterRepository,
  isHostRepository,
} from '../src/core/repositories/selfProject/selfProject'
import { readProjectConfig } from '../src/core/repositories/projectConfig/projectConfig'

async function repository(props: { base: string; name: string; agentCenter: boolean }) {
  const root = join(props.base, props.name)
  await mkdir(join(root, 'src', 'cli'), { recursive: true })
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ name: props.agentCenter ? 'agent-center' : props.name }),
  )
  await writeFile(join(root, 'src', 'cli', 'ac.ts'), 'export {}\n')
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('add', '.')
  git('commit', '-q', '-m', 'init')
  return root
}

test('finds the Agent Center repository a host snapshot comes from', async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'ac-self-')))
  try {
    const repo = await repository({ base, name: 'agent-center', agentCenter: true })
    const snapshot = join(base, 'host', 'abc123')
    execFileSync('git', ['worktree', 'add', '-q', '--detach', snapshot, 'main'], {
      cwd: repo,
    })

    assert.deepEqual(await findAgentCenterRepository({ hostHome: snapshot }), { repo })
    // Source mode: the host runs from the checkout itself.
    assert.deepEqual(await findAgentCenterRepository({ hostHome: repo }), { repo })
    assert.equal(await isHostRepository({ root: repo, hostHome: snapshot }), true)

    const other = await repository({ base, name: 'mailboxi', agentCenter: false })
    assert.equal(await isAgentCenterRepository({ root: other }), false)
    assert.equal(await isHostRepository({ root: other, hostHome: snapshot }), false)
    assert.deepEqual(await findAgentCenterRepository({ hostHome: other }), { repo: null })
    assert.deepEqual(
      await findAgentCenterRepository({ hostHome: join(base, 'missing') }),
      {
        repo: null,
      },
    )
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('the Agent Center repository runs its agents in worktrees', async () => {
  const root = join(import.meta.dirname, '..')
  assert.equal(await isAgentCenterRepository({ root }), true)
  const { config, diagnostics } = await readProjectConfig({ root })
  assert.deepEqual(diagnostics, [])
  assert.equal(config.workspaces?.agentWorktrees, true)
})
