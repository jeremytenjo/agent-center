import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import test from 'node:test'

import { startAntigravity } from '../src/core/agents/startAntigravity/startAntigravity'
import {
  antigravityEnvironment,
  STRIPPED_ANTIGRAVITY_VARIABLES,
} from '../src/core/agents/startAntigravity/utils/antigravityEnvironment/antigravityEnvironment'

/** Records the environment it was started with, then waits to be stopped. */
const fakeAgy = `#!/usr/bin/env node
require('node:fs').writeFileSync(process.env.AC_TEST_AGY_ENV, JSON.stringify(process.env))
process.stdin.resume()
`

test('agy runs on the Google account even when the shell holds an API key or a Cloud project', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ac-antigravity-env-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const command = join(root, 'fake-agy')
  const record = join(root, 'env.json')
  await writeFile(command, fakeAgy, { mode: 0o700 })
  const env = {
    ...process.env,
    AC_TEST_AGY_ENV: record,
    ...Object.fromEntries(
      STRIPPED_ANTIGRAVITY_VARIABLES.map((name) => [name, 'ambient']),
    ),
  }

  const client = startAntigravity({ command, cwd: root, env })
  try {
    let seen: Record<string, string> | null = null
    for (let attempt = 0; attempt < 200 && !seen; attempt++) {
      seen = await readFile(record, 'utf8')
        .then((data) => JSON.parse(data) as Record<string, string>)
        .catch(() => null)
      if (!seen) await setTimeout(25)
    }
    assert.ok(seen, 'the fake agy never started')
    for (const name of STRIPPED_ANTIGRAVITY_VARIABLES)
      assert.equal(seen[name], undefined, `${name} reached agy`)
    // Everything else passes through, including the person's PATH and HOME.
    assert.equal(seen.AC_TEST_AGY_ENV, record)
    assert.equal(seen.PATH, process.env.PATH)
    assert.equal(seen.HOME, process.env.HOME)
  } finally {
    await client.close()
  }
})

test('the stripped names match regardless of case, as Windows names do', () => {
  const result = antigravityEnvironment({
    env: {
      gemini_api_key: 'key',
      Google_Cloud_Project: 'project',
      GEMINI_HOME: '/home',
    },
  })
  // GEMINI_HOME is where the person's own agy sign-in may live, so it stays.
  assert.deepEqual(result, { GEMINI_HOME: '/home' })
})
