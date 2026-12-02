import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  clearClaudeAuthStatusCache,
  readClaudeAuthStatus,
} from '../src/core/agents/claudeAccounts/claudeAccounts'

/**
 * A stand-in `claude auth status --json` that follows a script of answers,
 * one per call: "in" (signed in), "out" (signed out, exit 1), "fail" (no
 * answer, exit 1), or "slow" (signed in after a delay). Each call is logged.
 */
async function fakeClaude(script: string[]): Promise<{
  command: string
  calls: () => Promise<number>
  cleanup: () => Promise<void>
}> {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-claude-status-'))
  const log = join(directory, 'calls.log')
  const command = join(directory, 'claude')
  await writeFile(
    command,
    `#!/usr/bin/env node
const fs = require('node:fs')
fs.appendFileSync(${JSON.stringify(log)}, 'x')
const script = ${JSON.stringify(script)}
const step = script[Math.min(fs.readFileSync(${JSON.stringify(log)}, 'utf8').length, script.length) - 1]
if (step === 'in') { console.log(JSON.stringify({ loggedIn: true, email: 'e2e@example.com' })); process.exit(0) }
if (step === 'out') { console.log(JSON.stringify({ loggedIn: false })); process.exit(1) }
if (step === 'slow') setTimeout(() => { console.log(JSON.stringify({ loggedIn: true })); process.exit(0) }, 300)
else { console.error('status unavailable'); process.exit(1) }
`,
  )
  await chmod(command, 0o755)
  return {
    command,
    calls: async () => (await readFile(log, 'utf8').catch(() => '')).length,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  }
}

test('a probe with no answer keeps the last signed-in status', async () => {
  clearClaudeAuthStatusCache()
  const fake = await fakeClaude(['in', 'fail', 'fail'])
  try {
    const first = await readClaudeAuthStatus({ configDir: null, command: fake.command })
    assert.equal(first.signedIn, true)
    for (let index = 0; index < 2; index++) {
      const next = await readClaudeAuthStatus({
        configDir: null,
        command: fake.command,
        fresh: true,
      })
      assert.equal(next.signedIn, true)
      assert.notEqual(next.unknown, true)
    }
    assert.equal(await fake.calls(), 3)
  } finally {
    clearClaudeAuthStatusCache()
    await fake.cleanup()
  }
})

test('a first probe with no answer is unknown, not signed out', async () => {
  clearClaudeAuthStatusCache()
  const fake = await fakeClaude(['fail'])
  try {
    const status = await readClaudeAuthStatus({ configDir: null, command: fake.command })
    assert.equal(status.unknown, true)
  } finally {
    clearClaudeAuthStatusCache()
    await fake.cleanup()
  }
})

test('a signed-out answer is reported even when the CLI exits non-zero', async () => {
  clearClaudeAuthStatusCache()
  const fake = await fakeClaude(['in', 'out'])
  try {
    await readClaudeAuthStatus({ configDir: null, command: fake.command })
    const status = await readClaudeAuthStatus({
      configDir: null,
      command: fake.command,
      fresh: true,
    })
    assert.equal(status.signedIn, false)
    assert.notEqual(status.unknown, true)
  } finally {
    clearClaudeAuthStatusCache()
    await fake.cleanup()
  }
})

test('a missing CLI reads as signed out', async () => {
  clearClaudeAuthStatusCache()
  const status = await readClaudeAuthStatus({
    configDir: null,
    command: join(tmpdir(), 'agent-center-no-such-claude'),
  })
  assert.equal(status.signedIn, false)
  assert.notEqual(status.unknown, true)
  clearClaudeAuthStatusCache()
})

test('concurrent status reads share one CLI probe', async () => {
  clearClaudeAuthStatusCache()
  const fake = await fakeClaude(['slow'])
  try {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        readClaudeAuthStatus({ configDir: null, command: fake.command }),
      ),
    )
    assert.ok(results.every((status) => status.signedIn))
    assert.equal(await fake.calls(), 1)
  } finally {
    clearClaudeAuthStatusCache()
    await fake.cleanup()
  }
})
